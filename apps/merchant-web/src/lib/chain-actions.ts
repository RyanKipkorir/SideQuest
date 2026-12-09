'use client';
/**
 * LIVE, Arc Testnet: the business's side of the SideQuest contracts (UNREVIEWED testnet code), sent from the
 * business's payout wallet after the merchant confirms on screen. Nothing here runs on its own.
 *
 * - Bookings (DepositEscrow): accept, decline, complete(damageClaim). Only the booking's merchant wallet can.
 * - Purchases (PaymentVault): releaseWithAttestation / refund with a verifier attestation from the API.
 * - Withdraw: claim() from the vault or escrow. Payouts are pull-based.
 * - Fees (MerchantBilling): payRegistration / payInvoice, each after approving exactly the amount.
 */
import { NetworkNotAddedError, switchActiveNetwork } from '@dynamic-labs-sdk/client';
import { createWalletClientForWalletAccount } from '@dynamic-labs-sdk/evm/viem';
import { ARC_TESTNET_CHAIN_ID, USDC_ERC20_ADDRESS, contractErrorMessage, depositEscrowAbi, merchantBillingAbi, paymentVaultAbi } from '@sidequest/shared';
import { createPublicClient, erc20Abi, http, type Abi, type Address, type Hash, type Hex } from 'viem';
import { arcTestnet } from 'viem/chains';
import { dynamicClient, walletAccountFor } from './dynamic-client';

export const arcPublic = createPublicClient({ chain: arcTestnet, transport: http(process.env.NEXT_PUBLIC_ARC_RPC_URL || 'https://rpc.testnet.arc.io') });

async function send(from: string, call: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }, what: string): Promise<Hash> {
  const walletAccount = walletAccountFor(from);
  if (!walletAccount) throw new Error('Sign in with an account that controls the payout wallet.');
  try {
    try {
      await switchActiveNetwork({ walletAccount, networkId: String(ARC_TESTNET_CHAIN_ID) }, dynamicClient);
    } catch (err) {
      if (err instanceof NetworkNotAddedError) throw new Error('Arc Testnet is not enabled for this Dynamic environment.');
      throw err;
    }
    const wallet = await createWalletClientForWalletAccount({ walletAccount }, dynamicClient);
    const hash = await wallet.writeContract({ ...call, chain: arcTestnet, account: walletAccount.address as Address } as never);
    const r = await arcPublic.waitForTransactionReceipt({ hash, timeout: 60_000 });
    if (r.status !== 'success') throw new Error(`${what} failed on chain. Nothing moved.`);
    return hash;
  } catch (err) {
    throw new Error(contractErrorMessage(err));
  }
}

const approve = (from: string, spender: Address, amount: bigint) =>
  send(from, { address: USDC_ERC20_ADDRESS, abi: erc20Abi as Abi, functionName: 'approve', args: [spender, amount] }, 'The USDC approval');

export const escrow = {
  accept: (from: string, contract: string, ref: string) => send(from, { address: contract as Address, abi: depositEscrowAbi as Abi, functionName: 'accept', args: [ref as Hex] }, 'Accepting'),
  decline: (from: string, contract: string, ref: string) => send(from, { address: contract as Address, abi: depositEscrowAbi as Abi, functionName: 'decline', args: [ref as Hex] }, 'Declining'),
  complete: (from: string, contract: string, ref: string, damageMinor: bigint) =>
    send(from, { address: contract as Address, abi: depositEscrowAbi as Abi, functionName: 'complete', args: [ref as Hex, damageMinor] }, 'Completing'),
};

type Att = { contract: string; attestation: Record<string, string>; signature: string };
export const vault = {
  release: (from: string, a: Att) =>
    send(from, {
      address: a.contract as Address,
      abi: paymentVaultAbi as Abi,
      functionName: 'releaseWithAttestation',
      args: [{
        paymentId: a.attestation.paymentId as Hex, merchant: a.attestation.merchant as Address, salt: a.attestation.salt as Hex,
        merchantRef: a.attestation.merchantRef as Hex, payerUsername: a.attestation.payerUsername, encryptedRef: a.attestation.encryptedRef as Hex,
        deadline: BigInt(a.attestation.deadline), nonce: BigInt(a.attestation.nonce),
      }, a.signature as Hex],
    }, 'The release'),
  refund: (from: string, a: Att) =>
    send(from, {
      address: a.contract as Address,
      abi: paymentVaultAbi as Abi,
      functionName: 'refund',
      args: [{ paymentId: a.attestation.paymentId as Hex, reason: a.attestation.reason as Hex, deadline: BigInt(a.attestation.deadline), nonce: BigInt(a.attestation.nonce) }, a.signature as Hex],
    }, 'The refund'),
};

export async function claimable(owner: string, contracts: { vault?: string | null; escrow?: string | null }) {
  const read = (address: string | null | undefined, abi: Abi) =>
    address ? (arcPublic.readContract({ address: address as Address, abi, functionName: 'claimable', args: [owner as Address] }) as Promise<bigint>) : Promise.resolve(0n);
  const [v, e] = await Promise.all([read(contracts.vault, paymentVaultAbi as Abi), read(contracts.escrow, depositEscrowAbi as Abi)]);
  return { vault: v, escrow: e };
}

export const withdraw = (from: string, contract: string, which: 'vault' | 'escrow') =>
  send(from, { address: contract as Address, abi: (which === 'vault' ? paymentVaultAbi : depositEscrowAbi) as Abi, functionName: 'claim', args: [] }, 'The withdrawal');

export const billing = {
  async payRegistration(from: string, contract: string, merchantRef: string, feeMinor: bigint) {
    await approve(from, contract as Address, feeMinor);
    return send(from, { address: contract as Address, abi: merchantBillingAbi as Abi, functionName: 'payRegistration', args: [merchantRef as Hex] }, 'The registration payment');
  },
  async payInvoice(from: string, p: { contract: string; permit: Record<string, string>; signature: string }) {
    const amount = BigInt(p.permit.amount);
    await approve(from, p.contract as Address, amount);
    const t = p.permit;
    return send(from, {
      address: p.contract as Address,
      abi: merchantBillingAbi as Abi,
      functionName: 'payInvoice',
      args: [{
        merchantRef: t.merchantRef as Hex, invoiceRef: t.invoiceRef as Hex, month: Number(t.month), tier: Number(t.tier),
        amount, payer: t.payer as Address, deadline: BigInt(t.deadline),
      }, p.signature as Hex],
    }, 'The invoice payment');
  },
};

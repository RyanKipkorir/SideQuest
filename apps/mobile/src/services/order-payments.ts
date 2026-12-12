/**
 * LIVE, MOVES FUNDS: the player's side of the SideQuest PaymentVault (purchases) and DepositEscrow
 * (bookings) on Arc Testnet. UNREVIEWED testnet contracts. Every function here is called only after the
 * player confirms the exact amount in the app; nothing runs on its own.
 *
 * - pay: approve exactly the amount, wait for the receipt, then pay()/book() with the verifier-signed quote.
 * - refund: submit the verifier's RefundAttestation for a declined purchase (credits your balance in the vault).
 * - cancelBooking: DepositEscrow.cancel; the refund follows the booking's policy.
 * - withdraw: claim() your balance from one contract. Payouts and refunds are pull-based.
 */
import { switchActiveNetwork, type WalletAccount } from '@dynamic-labs-sdk/client';
import { isEvmWalletAccount } from '@dynamic-labs-sdk/evm';
import { createWalletClientForWalletAccount } from '@dynamic-labs-sdk/evm/viem';
import { USDC_ERC20_ADDRESS, contractErrorMessage, depositEscrowAbi, paymentVaultAbi } from '@sidequest/shared';
import type { components } from '@sidequest/shared/api';
import { erc20Abi, type Address, type Hash, type Hex } from 'viem';
import { arcTestnet } from '@/constants/arc';
import { ARC_NETWORK_ID, dynamicClient } from '@/services/dynamic-client';
import { arcClient } from '@/services/wallet';
import type { Order } from '@/hooks/use-orders';

export type SignedAttestation = components['schemas']['SignedAttestation'];

/** The contracts' own errors in plain words (viem decodes them from the ABI). */
export class ChainActionError extends Error {}

export async function walletFor(walletAccount: WalletAccount) {
  if (!isEvmWalletAccount(walletAccount)) throw new ChainActionError('No EVM wallet found for this account.');
  await switchActiveNetwork({ walletAccount, networkId: ARC_NETWORK_ID }, dynamicClient);
  const wallet = await createWalletClientForWalletAccount({ walletAccount }, dynamicClient);
  // The embedded wallet's client carries a local signer: viem signs through Dynamic and sends the raw
  // transaction. Passing the bare address instead would ask the RPC node to sign (eth_sendTransaction),
  // which Arc's public node refuses.
  if (!wallet.account) throw new ChainActionError('This wallet cannot sign transactions.');
  return { wallet, account: walletAccount.address as Address, signer: wallet.account };
}

export async function confirmed(hash: Hash, what: string) {
  const r = await arcClient.waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (r.status !== 'success') throw new ChainActionError(`${what} failed on chain. Nothing was moved.`);
  return hash;
}

/** Every error in the chain, outermost first (viem wraps the wallet's own error several layers deep). */
function errorChain(err: unknown): { name: string; message: string }[] {
  const out: { name: string; message: string }[] = [];
  let e: unknown = err;
  for (let i = 0; e && i < 8; i++) {
    const x = e as { name?: string; shortMessage?: string; details?: string; message?: string; cause?: unknown };
    out.push({ name: x.name ?? typeof e, message: String(x.details || x.shortMessage || x.message || e) });
    e = x.cause;
  }
  return out;
}

export async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ChainActionError) throw err;
    const chain = errorChain(err);
    console.error('[chain] transaction failed:', JSON.stringify(chain));
    const message = contractErrorMessage(err);
    // viem says "unknown error" when the wallet itself failed: show the wallet's own reason too.
    const root = chain[chain.length - 1];
    if (/unknown error/i.test(message) && root && root.message && !message.includes(root.message)) {
      throw new ChainActionError(`${message} Reason: ${root.message.slice(0, 200)}`);
    }
    throw new ChainActionError(message);
  }
}

export async function payOrderOnChain(walletAccount: WalletAccount, order: Order): Promise<Hash> {
  const p = order.payment;
  if (p.mode !== 'chain' || !p.contract || !p.verifierSignature || !p.signedTerms) throw new ChainActionError('This order has no on-chain quote.');
  if (Date.parse(p.expiresAt) - Date.now() < 60_000) throw new ChainActionError('This quote is about to expire. Start the order again for a fresh price.');
  return run(async () => {
    const { wallet, account, signer } = await walletFor(walletAccount);
    const t = p.signedTerms as Record<string, string | number>;
    const big = (k: string) => BigInt(t[k]);
    const contract = p.contract as Address;
    if (String(t.payer ?? t.customer).toLowerCase() !== account.toLowerCase()) throw new ChainActionError('This quote was made for a different wallet.');

    // Step 1: approve exactly this amount, and wait for it before paying.
    await confirmed(
      await wallet.writeContract({ address: USDC_ERC20_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [contract, BigInt(p.amountMinor)], chain: arcTestnet, account: signer }),
      'The USDC approval',
    );
    // Step 2: pay into the vault / escrow.
    const hash =
      order.kind === 'purchase'
        ? await wallet.writeContract({
            address: contract,
            abi: paymentVaultAbi,
            functionName: 'pay',
            args: [
              {
                orderRef: t.orderRef as Hex, payer: t.payer as Address, amount: big('amount'), merchantCommitment: t.merchantCommitment as Hex,
                feeBps: Number(t.feeBps), autoReleaseAt: big('autoReleaseAt'), expiresAt: big('expiresAt'), nonce: big('nonce'),
              },
              p.verifierSignature as Hex,
            ],
            chain: arcTestnet,
            account: signer,
          })
        : await wallet.writeContract({
            address: contract,
            abi: depositEscrowAbi,
            functionName: 'book',
            args: [
              {
                bookingRef: t.bookingRef as Hex, customer: t.customer as Address, merchant: t.merchant as Address,
                payment: big('payment'), deposit: big('deposit'), startsAt: big('startsAt'), endsAt: big('endsAt'),
                freeCancelUntil: big('freeCancelUntil'), lateCancelRefundBps: Number(t.lateCancelRefundBps), damageCapBps: Number(t.damageCapBps),
                merchantDeadline: big('merchantDeadline'), feeBps: Number(t.feeBps), expiresAt: big('expiresAt'),
              },
              p.verifierSignature as Hex,
            ],
            chain: arcTestnet,
            account: signer,
          });
    return confirmed(hash, 'The payment');
  });
}

/** Submits a RefundAttestation for a declined purchase. The full amount is credited to your vault balance. */
export async function refundOnChain(walletAccount: WalletAccount, att: SignedAttestation): Promise<Hash> {
  return run(async () => {
    const { wallet, signer } = await walletFor(walletAccount);
    const a = att.attestation;
    const hash = await wallet.writeContract({
      address: att.contract as Address,
      abi: paymentVaultAbi,
      functionName: 'refund',
      args: [{ paymentId: a.paymentId as Hex, reason: a.reason as Hex, deadline: BigInt(a.deadline), nonce: BigInt(a.nonce) }, att.signature as Hex],
      chain: arcTestnet,
      account: signer,
    });
    return confirmed(hash, 'The refund');
  });
}

/** DepositEscrow.cancel(ref): before check-in only. The refund follows the booking's policy. */
export async function cancelBookingOnChain(walletAccount: WalletAccount, order: Order): Promise<Hash> {
  if (!order.payment.contract) throw new ChainActionError('This booking has no escrow.');
  return run(async () => {
    const { wallet, signer } = await walletFor(walletAccount);
    const hash = await wallet.writeContract({
      address: order.payment.contract as Address,
      abi: depositEscrowAbi,
      functionName: 'cancel',
      args: [order.payment.orderRef as Hex],
      chain: arcTestnet,
      account: signer,
    });
    return confirmed(hash, 'The cancellation');
  });
}

export type Balances = { vault: bigint; escrow: bigint };

/** What each contract holds for this wallet, ready to withdraw (USDC, 6 decimals). */
export async function readClaimable(owner: Address, contracts: { vault: Address | null; escrow: Address | null }): Promise<Balances> {
  const read = (address: Address | null, abi: typeof paymentVaultAbi | typeof depositEscrowAbi) =>
    address ? (arcClient.readContract({ address, abi, functionName: 'claimable', args: [owner] }) as Promise<bigint>) : Promise.resolve(0n);
  const [vault, escrow] = await Promise.all([read(contracts.vault, paymentVaultAbi), read(contracts.escrow, depositEscrowAbi)]);
  return { vault, escrow };
}

/** claim(): sends your whole balance in that contract to your wallet. */
export async function withdrawOnChain(walletAccount: WalletAccount, contract: Address, which: 'vault' | 'escrow'): Promise<Hash> {
  return run(async () => {
    const { wallet, signer } = await walletFor(walletAccount);
    const hash = await wallet.writeContract({
      address: contract,
      abi: which === 'vault' ? paymentVaultAbi : depositEscrowAbi,
      functionName: 'claim',
      args: [],
      chain: arcTestnet,
      account: signer,
    });
    return confirmed(hash, 'The withdrawal');
  });
}

/** Shared with the quest contracts (services/quest-chain.ts). */
export { walletFor as chainWallet, confirmed as confirmedTx, run as chainRun };

/**
 * LIVE, MOVES FUNDS: the player's side of SideQuest's quest contracts on Arc Testnet (UNREVIEWED testnet
 * contracts). Each function runs only after the player confirms the exact USDC amount in the app.
 *
 * - create: approve QuestRegistry for creationFee + prize + deposit, then createQuest(permit, splits, params, sig).
 * - join: approve QuestVault for the entry fee (if any), then join(questId, permit, sig).
 * - finish: CompletionAttestor.attest(attestation, sig) with the verifier's signature (no USDC moves).
 * - claimWinnings / claimEntryRefund credit your QuestVault balance; withdraw() = claim() sends it to you.
 * - finalize / cancel: settle after the settle window, or cancel before anyone joined (funder).
 */
import type { WalletAccount } from '@dynamic-labs-sdk/client';
import { USDC_ERC20_ADDRESS, completionAttestorAbi, questRegistryAbi, questVaultAbi } from '@sidequest/shared';
import type { components } from '@sidequest/shared/api';
import { erc20Abi, type Address, type Hash, type Hex } from 'viem';
import { arcTestnet } from '@/constants/arc';
import { arcClient } from '@/services/wallet';
import { ChainActionError, chainRun, chainWallet, confirmedTx } from '@/services/order-payments';

export type CreatePermit = components['schemas']['CreatePermitView'];
export type JoinPermit = components['schemas']['JoinPermitView'];
export type Completion = components['schemas']['CompletionView'];

async function approveIfNeeded(walletAccount: WalletAccount, spender: Address, amount: bigint) {
  if (amount === 0n) return;
  const { wallet, account, signer } = await chainWallet(walletAccount);
  const balance = await arcClient.readContract({ address: USDC_ERC20_ADDRESS, abi: erc20Abi, functionName: 'balanceOf', args: [account] });
  if (balance < amount) throw new ChainActionError(`You need ${Number(amount) / 1e6} USDC in your wallet for this.`);
  await confirmedTx(
    await wallet.writeContract({ address: USDC_ERC20_ADDRESS, abi: erc20Abi, functionName: 'approve', args: [spender, amount], chain: arcTestnet, account: signer }),
    'The USDC approval',
  );
}

/** Creates the quest on chain. Returns the tx hash; the API picks the quest id up from QuestCreated. */
export function createQuestOnChain(walletAccount: WalletAccount, p: CreatePermit): Promise<Hash> {
  return chainRun(async () => {
    const { wallet, account, signer } = await chainWallet(walletAccount);
    const m = p.permit as unknown as Record<string, string>;
    if (m.creator.toLowerCase() !== account.toLowerCase()) throw new ChainActionError('This permit was made for a different wallet.');
    if (Number(m.deadline) * 1000 - Date.now() < 60_000) throw new ChainActionError('This permit is about to expire. Try again.');
    await approveIfNeeded(walletAccount, p.registry as Address, BigInt(p.approve.amountMinor));
    const hash = await wallet.writeContract({
      address: p.registry as Address,
      abi: questRegistryAbi,
      functionName: 'createQuest',
      args: [
        {
          creator: m.creator as Address, tier: Number(m.tier), detailsHash: m.detailsHash as Hex, payoutModel: Number(m.payoutModel),
          maxWinners: Number(m.maxWinners), rankSplitHash: m.rankSplitHash as Hex, modelParamsHash: m.modelParamsHash as Hex,
          entryFee: BigInt(m.entryFee), prizePool: BigInt(m.prizePool), deposit: BigInt(m.deposit), creationFee: BigInt(m.creationFee),
          joinOpensAt: BigInt(m.joinOpensAt), endsAt: BigInt(m.endsAt), settleWindow: BigInt(m.settleWindow), sponsor: m.sponsor as Address,
          nonce: BigInt(m.nonce), deadline: BigInt(m.deadline),
        },
        p.rankSplitBps,
        p.modelParams as Hex,
        p.signature as Hex,
      ],
      chain: arcTestnet,
      account: signer,
    });
    return confirmedTx(hash, 'Creating the quest');
  });
}

export function joinQuestOnChain(walletAccount: WalletAccount, p: JoinPermit): Promise<Hash> {
  return chainRun(async () => {
    const { wallet, account, signer } = await chainWallet(walletAccount);
    const m = p.permit as unknown as Record<string, string>;
    if (m.player.toLowerCase() !== account.toLowerCase()) throw new ChainActionError('This permit was made for a different wallet.');
    await approveIfNeeded(walletAccount, p.vault as Address, BigInt(p.approve.amountMinor));
    const hash = await wallet.writeContract({
      address: p.vault as Address,
      abi: questVaultAbi,
      functionName: 'join',
      args: [BigInt(p.chainQuestId), { player: m.player as Address, questId: BigInt(m.questId), nonce: BigInt(m.nonce), deadline: BigInt(m.deadline) }, p.signature as Hex],
      chain: arcTestnet,
      account: signer,
    });
    return confirmedTx(hash, 'Joining');
  });
}

export function finishQuestOnChain(walletAccount: WalletAccount, c: Completion): Promise<Hash> {
  return chainRun(async () => {
    const { wallet, signer } = await chainWallet(walletAccount);
    const a = c.attestation as unknown as Record<string, string>;
    const hash = await wallet.writeContract({
      address: c.attestor as Address,
      abi: completionAttestorAbi,
      functionName: 'attest',
      args: [
        { questId: BigInt(a.questId), player: a.player as Address, finishedAt: BigInt(a.finishedAt), rank: Number(a.rank), nonce: BigInt(a.nonce), deadline: BigInt(a.deadline) },
        c.signature as Hex,
      ],
      chain: arcTestnet,
      account: signer,
    });
    return confirmedTx(hash, 'Recording your finish');
  });
}

type VaultCall = 'claimWinnings' | 'claimEntryRefund' | 'finalize';

/** claimWinnings / claimEntryRefund / finalize on QuestVault for one quest. */
export function questVaultCall(walletAccount: WalletAccount, vault: Address, fn: VaultCall, chainQuestId: string): Promise<Hash> {
  return chainRun(async () => {
    const { wallet, signer } = await chainWallet(walletAccount);
    const hash = await wallet.writeContract({ address: vault, abi: questVaultAbi, functionName: fn, args: [BigInt(chainQuestId)], chain: arcTestnet, account: signer });
    return confirmedTx(hash, fn === 'finalize' ? 'Settling the quest' : 'The claim');
  });
}

/** QuestRegistry.cancel: funder only, before anyone joined. Prize and deposit are returned (not the creation fee). */
export function cancelQuestOnChain(walletAccount: WalletAccount, registry: Address, chainQuestId: string): Promise<Hash> {
  return chainRun(async () => {
    const { wallet, signer } = await chainWallet(walletAccount);
    const hash = await wallet.writeContract({ address: registry, abi: questRegistryAbi, functionName: 'cancel', args: [BigInt(chainQuestId)], chain: arcTestnet, account: signer });
    return confirmedTx(hash, 'Cancelling the quest');
  });
}

/** QuestVault.claim(): withdraws your whole quest balance to your wallet. */
export function withdrawQuestBalance(walletAccount: WalletAccount, vault: Address): Promise<Hash> {
  return chainRun(async () => {
    const { wallet, signer } = await chainWallet(walletAccount);
    const hash = await wallet.writeContract({ address: vault, abi: questVaultAbi, functionName: 'claim', chain: arcTestnet, account: signer });
    return confirmedTx(hash, 'The withdrawal');
  });
}

export async function questVaultBalance(vault: Address, owner: Address): Promise<bigint> {
  return arcClient.readContract({ address: vault, abi: questVaultAbi, functionName: 'claimable', args: [owner] });
}

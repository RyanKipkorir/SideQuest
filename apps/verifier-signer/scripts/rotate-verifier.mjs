// Rotates Authority.verifier to the Circle verifier wallet, from the admin wallet (a Circle developer-controlled
// wallet, ADMIN_WALLET_ID). Two steps an hour apart (Authority.verifierDelay):
//   npm run rotate-verifier -- status
//   npm run rotate-verifier -- propose --confirm
//   npm run rotate-verifier -- activate --confirm     (after activatesAt)
//   npm run rotate-verifier -- cancel --confirm
// Moves no funds. It sends an admin transaction whose gas is paid in USDC by the admin wallet.
import { ARC_TESTNET_DEPLOYMENT, authorityAbi } from '@sidequest/shared';
import { createPublicClient, getAddress, http } from 'viem';
import { arcTestnet } from 'viem/chains';
import { circleClient } from '../src/circle.mjs';

const [cmd = 'status'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const confirmed = process.argv.includes('--confirm');
const authority = getAddress(process.env.AUTHORITY_ADDRESS || ARC_TESTNET_DEPLOYMENT.Authority.address);
const chain = createPublicClient({ chain: arcTestnet, transport: http(process.env.ARC_RPC_URL || 'https://rpc.testnet.arc.io') });
const read = (functionName) => chain.readContract({ address: authority, abi: authorityAbi, functionName });
const circle = circleClient({ apiKey: process.env.CIRCLE_API_KEY, entitySecret: process.env.CIRCLE_ENTITY_SECRET });

const verifierWallet = (await circle.getWallet({ id: process.env.VERIFIER_WALLET_ID })).data?.wallet;
if (!verifierWallet) throw new Error('VERIFIER_WALLET_ID not found');
const target = getAddress(verifierWallet.address);
const [current, pending, activatesAt, delay] = await Promise.all([read('verifier'), read('pendingVerifier'), read('activatesAt'), read('verifierDelay')]);
console.log({ authority, current, pending, activatesAt: Number(activatesAt) ? new Date(Number(activatesAt) * 1000).toISOString() : null, delaySeconds: Number(delay), target });
if (cmd === 'status') process.exit(0);
if (getAddress(current) === target && cmd !== 'cancel') { console.log('The verifier is already this wallet.'); process.exit(0); }

const calls = {
  propose: { sig: 'proposeVerifier(address)', params: [target] },
  activate: { sig: 'activateVerifier()', params: [] },
  cancel: { sig: 'cancelVerifierRotation()', params: [] },
};
const call = calls[cmd];
if (!call) throw new Error(`Unknown command ${cmd}`);
if (cmd === 'activate' && Number(activatesAt) * 1000 > Date.now()) throw new Error('Too early: wait until activatesAt.');
if (!confirmed) { console.log(`Would call Authority.${call.sig} from ADMIN_WALLET_ID. Re-run with --confirm.`); process.exit(0); }

const tx = await circle.createContractExecutionTransaction({
  walletId: process.env.ADMIN_WALLET_ID,
  contractAddress: authority,
  abiFunctionSignature: call.sig,
  abiParameters: call.params,
  fee: { type: 'level', config: { feeLevel: 'MEDIUM' } },
});
const id = tx.data?.id;
console.log(`Circle transaction ${id} submitted; waiting for a final state...`);
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const t = (await circle.getTransaction({ id })).data?.transaction;
  if (['COMPLETE', 'FAILED', 'DENIED', 'CANCELLED'].includes(t?.state)) {
    console.log(t.state, t.txHash ?? '', t.errorReason ?? '');
    process.exit(t.state === 'COMPLETE' ? 0 : 1);
  }
}
console.log('Still pending; check it later with: npm run rotate-verifier -- status');

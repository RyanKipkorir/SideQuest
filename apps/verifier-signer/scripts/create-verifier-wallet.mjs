// Creates the verifier key as a Circle developer-controlled EOA on Arc Testnet and prints its id and address.
// No funds are needed: the verifier only signs. Run once: npm run create-wallet -- --confirm
import { circleClient } from '../src/circle.mjs';

if (!process.argv.includes('--confirm')) {
  console.log('This creates a new Circle wallet set and one EOA wallet on ARC-TESTNET to act as the SideQuest verifier.');
  console.log('Re-run with --confirm to go ahead.');
  process.exit(0);
}
const client = circleClient({ apiKey: process.env.CIRCLE_API_KEY, entitySecret: process.env.CIRCLE_ENTITY_SECRET });
const set = (await client.createWalletSet({ name: 'SideQuest verifier' })).data?.walletSet;
const wallets = (await client.createWallets({ walletSetId: set.id, blockchains: ['ARC-TESTNET'], accountType: 'EOA', count: 1 })).data?.wallets ?? [];
const w = wallets[0];
console.log(`VERIFIER_WALLET_ID=${w.id}`);
console.log(`verifier address: ${w.address}`);
console.log('Put VERIFIER_WALLET_ID in apps/verifier-signer/.env, then run: npm run rotate-verifier -- propose');

// Lists this Circle account's wallets on ARC-TESTNET (id, address, type). Read-only.
import { circleClient } from '../src/circle.mjs';
const client = circleClient({ apiKey: process.env.CIRCLE_API_KEY, entitySecret: process.env.CIRCLE_ENTITY_SECRET });
const res = await client.listWallets({ blockchain: 'ARC-TESTNET', pageSize: 50 });
for (const w of res.data?.wallets ?? []) console.log(`${w.id}  ${w.address}  ${w.accountType}  ${w.state}`);

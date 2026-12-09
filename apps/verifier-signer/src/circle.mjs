// Circle developer-controlled wallet as the verifier's key store. Circle holds the key (MPC); this only asks it to sign.
import { initiateDeveloperControlledWalletsClient } from '@circle-fin/developer-controlled-wallets';
import { getAddress } from 'viem';

export function circleClient({ apiKey, entitySecret }) {
  return initiateDeveloperControlledWalletsClient({ apiKey, entitySecret });
}

export async function circleSigner({ apiKey, entitySecret, walletId }) {
  const client = circleClient({ apiKey, entitySecret });
  const wallet = (await client.getWallet({ id: walletId })).data?.wallet;
  if (!wallet?.address) throw new Error('VERIFIER_WALLET_ID was not found in this Circle account.');
  if (wallet.accountType && wallet.accountType !== 'EOA') throw new Error('The verifier wallet must be an EOA: the contracts recover an ECDSA signer.');
  return {
    address: getAddress(wallet.address),
    async sign(td) {
      const res = await client.signTypedData({ walletId, data: JSON.stringify(td), memo: `SideQuest ${td.primaryType}` });
      const sig = res.data?.signature;
      if (!sig || !/^0x[0-9a-fA-F]{130}$/.test(sig)) throw new Error('Circle returned no signature');
      return sig;
    },
  };
}

// SideQuest verifier signer. POST /sign { typedData } with `Authorization: Bearer SIGNER_TOKEN` -> { signature }.
// The signature comes from a Circle developer-controlled wallet (MPC; no private key here or in the API).
// Every signature is checked locally to recover to the verifier address before it is returned.
import { timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { getAddress, recoverTypedDataAddress } from 'viem';
import { allowedTypes, checkTypedData, contractAddresses, PolicyError } from './policy.mjs';

const MAX_BODY = 16 * 1024;

function tokenOk(header, token) {
  const got = Buffer.from(String(header ?? '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** @param {{ sign: (td: object) => Promise<string>, verifierAddress: string, token: string, addresses: Record<string,string>, allowed: Set<string>, log?: (m: string) => void }} o */
export function createSignerServer(o) {
  if (!o.token || o.token.length < 32) throw new Error('SIGNER_TOKEN must be at least 32 characters.');
  const verifier = getAddress(o.verifierAddress);
  const log = o.log ?? ((m) => console.log(m));
  return http.createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true, verifier });
      if (req.method !== 'POST' || req.url !== '/sign') return send(res, 404, { error: 'not found' });
      if (!tokenOk(req.headers.authorization, o.token)) return send(res, 401, { error: 'unauthorised' });
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_BODY) return send(res, 413, { error: 'too large' });
      }
      const body = JSON.parse(raw || '{}');
      const td = checkTypedData(body.typedData, { addresses: o.addresses, allowed: o.allowed });
      const signature = await o.sign(td);
      const signer = await recoverTypedDataAddress({ ...td, types: { [td.primaryType]: td.types[td.primaryType] }, signature });
      if (getAddress(signer) !== verifier) {
        log(`refused: signature recovered to ${signer}, expected ${verifier}`);
        return send(res, 502, { error: 'signature did not recover to the verifier' });
      }
      // Log the type and ref only; never the full message.
      const m = td.message;
      log(`signed ${td.primaryType} ${m.orderRef ?? m.bookingRef ?? m.paymentId ?? m.invoiceRef ?? ''}`.trim());
      return send(res, 200, { signature, signer });
    } catch (err) {
      if (err instanceof PolicyError) return send(res, 422, { error: err.message });
      if (err instanceof SyntaxError) return send(res, 400, { error: 'bad json' });
      log(`sign failed: ${err?.message ?? err}`);
      return send(res, 502, { error: 'signing failed' });
    }
  });
}

async function main() {
  const need = (k) => {
    const v = process.env[k];
    if (!v) throw new Error(`${k} is not set. See apps/verifier-signer/.env.example.`);
    return v;
  };
  const { circleSigner } = await import('./circle.mjs');
  const backend = await circleSigner({
    apiKey: need('CIRCLE_API_KEY'),
    entitySecret: need('CIRCLE_ENTITY_SECRET'),
    walletId: need('VERIFIER_WALLET_ID'),
  });
  const server = createSignerServer({
    sign: backend.sign,
    verifierAddress: backend.address,
    token: need('SIGNER_TOKEN'),
    addresses: contractAddresses(),
    allowed: allowedTypes(),
  });
  const port = Number(process.env.PORT ?? 3100);
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log(`verifier signer for ${backend.address} on http://${host}:${port}`));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

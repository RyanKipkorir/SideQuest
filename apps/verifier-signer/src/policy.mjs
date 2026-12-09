// The signing policy: what this service agrees to sign. Anything else is refused before Circle is asked.
import {
  ARC_TESTNET_CHAIN_ID,
  ARC_TESTNET_DEPLOYMENT,
  EIP712_DOMAIN_NAMES,
  EIP712_TYPES,
  EIP712_TYPE_DOMAIN,
  EIP712_VERSION,
  MAX_SIGNATURE_LIFETIME_S,
} from '@sidequest/shared';
import { getAddress, isAddress } from 'viem';

/** Contract addresses from the environment (one per contract), falling back to the Arc Testnet deployment. */
export function contractAddresses(env = process.env) {
  const out = {};
  for (const name of Object.keys(EIP712_DOMAIN_NAMES)) {
    const key = `${name.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase()}_ADDRESS`;
    const raw = env[key] || ARC_TESTNET_DEPLOYMENT[name].address;
    if (!isAddress(raw, { strict: false })) throw new Error(`${key} is not an address`);
    out[name] = getAddress(raw);
  }
  return out;
}

/** Which primary types this deployment may sign. Phase 3 needs the payment ones; quests come later. */
export function allowedTypes(env = process.env) {
  const list = (env.SIGNER_ALLOWED_TYPES || 'PayQuote,ReleaseAttestation,RefundAttestation,BookingTerms,InvoicePermit,CreatePermit,JoinPermit,CompletionAttestation')
    .split(',').map((s) => s.trim()).filter(Boolean);
  for (const t of list) if (!(t in EIP712_TYPES)) throw new Error(`Unknown type in SIGNER_ALLOWED_TYPES: ${t}`);
  return new Set(list);
}

const sameFields = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((f, i) => f && f.name === b[i].name && f.type === b[i].type);

const UINT = /^uint(\d+)$/;
function checkValue(type, v, where) {
  const m = UINT.exec(type);
  if (m) {
    if (typeof v !== 'string' && typeof v !== 'number') throw new PolicyError(`${where} must be a number`);
    if (!/^\d+$/.test(String(v))) throw new PolicyError(`${where} must be a non-negative integer`);
    if (BigInt(v) >= 1n << BigInt(m[1])) throw new PolicyError(`${where} is too large for ${type}`);
    return;
  }
  if (type === 'address') { if (typeof v !== 'string' || !isAddress(v, { strict: false })) throw new PolicyError(`${where} must be an address`); return; }
  if (type === 'bytes32') { if (typeof v !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(v)) throw new PolicyError(`${where} must be bytes32`); return; }
  if (type === 'bytes') { if (typeof v !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(v)) throw new PolicyError(`${where} must be hex bytes`); return; }
  if (type === 'string') { if (typeof v !== 'string') throw new PolicyError(`${where} must be a string`); return; }
  throw new PolicyError(`${where}: unsupported type ${type}`);
}

export class PolicyError extends Error {}

/**
 * Validates a typed-data request and returns it normalised (numbers as decimal strings, EIP712Domain added).
 * Rules: known primary type on the allow list; exact field list; the domain is that type's contract on Arc
 * Testnet; the message expires in the future and within MAX_SIGNATURE_LIFETIME_S; per-type limits.
 */
export function checkTypedData(td, { addresses, allowed, now = Math.floor(Date.now() / 1000) }) {
  if (!td || typeof td !== 'object') throw new PolicyError('typedData is required');
  const { primaryType, domain, types, message } = td;
  if (!(primaryType in EIP712_TYPES) || !allowed.has(primaryType)) throw new PolicyError(`Refusing to sign ${String(primaryType)}`);
  const spec = EIP712_TYPES[primaryType];
  if (!types || !sameFields(types[primaryType], spec)) throw new PolicyError(`${primaryType} fields do not match the contract`);
  const extra = Object.keys(types).filter((k) => k !== primaryType && k !== 'EIP712Domain');
  if (extra.length) throw new PolicyError('Unexpected extra types');

  const contract = EIP712_TYPE_DOMAIN[primaryType];
  if (!domain || domain.name !== EIP712_DOMAIN_NAMES[contract] || String(domain.version) !== EIP712_VERSION) throw new PolicyError('Wrong domain');
  if (Number(domain.chainId) !== ARC_TESTNET_CHAIN_ID) throw new PolicyError('Wrong chain');
  if (!domain.verifyingContract || !isAddress(domain.verifyingContract, { strict: false }) || getAddress(domain.verifyingContract) !== addresses[contract]) {
    throw new PolicyError(`verifyingContract must be the ${contract}`);
  }
  if (!message || typeof message !== 'object') throw new PolicyError('message is required');
  const keys = Object.keys(message);
  if (keys.length !== spec.length || !spec.every((f) => keys.includes(f.name))) throw new PolicyError('message fields do not match');
  for (const f of spec) checkValue(f.type, message[f.name], `${primaryType}.${f.name}`);

  const expiry = BigInt(message.expiresAt ?? message.deadline);
  if (expiry <= BigInt(now)) throw new PolicyError('Already expired');
  if (expiry > BigInt(now + MAX_SIGNATURE_LIFETIME_S)) throw new PolicyError(`Lifetime over ${MAX_SIGNATURE_LIFETIME_S}s`);

  // Per-type sanity limits (the contracts enforce the rest).
  if ('feeBps' in message && BigInt(message.feeBps) > 100n) throw new PolicyError('feeBps over the contract maximum');
  if (primaryType === 'PayQuote') {
    const ara = BigInt(message.autoReleaseAt);
    if (ara < BigInt(now + 3600) || ara > BigInt(now + 30 * 86400)) throw new PolicyError('autoReleaseAt must be 1h to 30d ahead');
    if (BigInt(message.amount) === 0n) throw new PolicyError('amount is zero');
  }
  if (primaryType === 'BookingTerms') {
    const m = message;
    if (getAddress(m.customer) === getAddress(m.merchant)) throw new PolicyError('customer equals merchant');
    if (!(BigInt(m.startsAt) > BigInt(now) && BigInt(m.endsAt) > BigInt(m.startsAt))) throw new PolicyError('Bad booking times');
    if (BigInt(m.freeCancelUntil) > BigInt(m.startsAt) || BigInt(m.merchantDeadline) < BigInt(m.endsAt)) throw new PolicyError('Bad cancellation window');
    if (BigInt(m.lateCancelRefundBps) > 10000n || BigInt(m.damageCapBps) > 10000n) throw new PolicyError('bps over 10000');
  }
  if (primaryType === 'ReleaseAttestation') {
    if (!/^[A-Za-z0-9_.-]{0,32}$/.test(message.payerUsername)) throw new PolicyError('payerUsername not allowed');
    if ((message.encryptedRef.length - 2) / 2 > 64) throw new PolicyError('encryptedRef over 64 bytes');
  }

  if (primaryType === 'CreatePermit') {
    const m = message;
    if (Number(m.tier) > 4 || Number(m.payoutModel) > 3) throw new PolicyError('Unknown tier or payout model');
    if (Number(m.maxWinners) < 1) throw new PolicyError('maxWinners must be at least 1');
    if (BigInt(m.prizePool) === 0n) throw new PolicyError('prizePool is zero');
    if (!(BigInt(m.endsAt) > BigInt(m.joinOpensAt) && BigInt(m.endsAt) > BigInt(now))) throw new PolicyError('Bad quest times');
    if (BigInt(m.endsAt) - BigInt(m.joinOpensAt) > 366n * 86400n) throw new PolicyError('Quest longer than a year');
  }
  if (primaryType === 'CompletionAttestation') {
    if (BigInt(message.finishedAt) > BigInt(now + 60)) throw new PolicyError('finishedAt is in the future');
  }

  const normalised = Object.fromEntries(spec.map((f) => [f.name, UINT.test(f.type) ? String(BigInt(message[f.name])) : message[f.name]]));
  return {
    primaryType,
    domain: { name: domain.name, version: EIP712_VERSION, chainId: ARC_TESTNET_CHAIN_ID, verifyingContract: addresses[contract] },
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
      ],
      [primaryType]: spec.map((f) => ({ name: f.name, type: f.type })),
    },
    message: normalised,
  };
}

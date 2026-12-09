export * from './levels.js';
export * from './schemas.js';
export * from './links.js';

/** Arc Testnet. USDC is the native gas token, 18 decimals. Amounts are integers in the smallest unit. */
export const ARC_TESTNET_CHAIN_ID = 5042002;
export const USDC_DECIMALS = 18;
/** Arc's USDC ERC-20 interface: same balance as native USDC, counted with 6 decimals. Contracts use this. */
export const USDC_ERC20_ADDRESS = '0x3600000000000000000000000000000000000000';
export const USDC_ERC20_DECIMALS = 6;
export * from './merchants.js';
export * from './steps.js';
export * from './billing.js';
export * from './experience.js';
export * from './age.js';
export * from './location.js';
export * from './orders.js';
export * from './eip712.js';
export * from './contracts.js';
export * from './safety.js';
export * from './quests.js';

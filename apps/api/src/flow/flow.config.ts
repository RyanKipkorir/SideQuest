import { config } from '../config';

/**
 * Dynamic Flow (pay-in) settings. All of it comes from the environment; nothing secret is hard-coded.
 *
 * - DYNAMIC_FLOW_API_TOKEN: a Dynamic environment API token with the `flow.write` scope
 *   (Dynamic Console → Developer → API Tokens). Server-side only.
 * - DYNAMIC_FLOW_WEBHOOK_SECRET: the signing secret of the webhook created in Console → Developer → Webhooks.
 * - FLOW_SETTLEMENT_CHAIN_ID / FLOW_SETTLEMENT_USDC: where USDC is settled. Dynamic's docs list Base Sepolia
 *   (84532) for testing and do not list Arc, so the default is Base Sepolia USDC.
 * - FLOW_SOURCE_CHAINS: JSON list of chains players may pay from, `[{"chainName":"EVM","chainId":"84532","label":"Base Sepolia"}]`.
 *
 * Flow is an enterprise feature: Dynamic must enable it for the environment. Without the token the
 * endpoints answer 503 and the app shows that pay-in is not available.
 */
export type FlowSourceChain = { chainName: string; chainId: string; label: string };

const BASE_SEPOLIA_USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';

export const flowConfig = {
  apiBase: () => (process.env.DYNAMIC_API_BASE ?? 'https://app.dynamic.xyz/api/v0').replace(/\/$/, ''),
  environmentId: () => config.dynamicEnvironmentId(),
  apiToken: (): string | null => process.env.DYNAMIC_FLOW_API_TOKEN || null,
  webhookSecret: (): string | null => process.env.DYNAMIC_FLOW_WEBHOOK_SECRET || null,
  settlementChainId: () => process.env.FLOW_SETTLEMENT_CHAIN_ID ?? '84532',
  settlementChainLabel: () => process.env.FLOW_SETTLEMENT_CHAIN_LABEL ?? 'Base Sepolia',
  settlementUsdc: () => process.env.FLOW_SETTLEMENT_USDC ?? BASE_SEPOLIA_USDC,
  sourceChains: (): FlowSourceChain[] => {
    const raw = process.env.FLOW_SOURCE_CHAINS;
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as FlowSourceChain[];
        if (Array.isArray(parsed) && parsed.every((c) => c.chainName && c.chainId && c.label)) return parsed;
      } catch {
        /* fall through to the default */
      }
    }
    return [{ chainName: 'EVM', chainId: '84532', label: 'Base Sepolia' }];
  },
  minUsd: () => Number(process.env.FLOW_MIN_USD ?? 1),
  maxUsd: () => Number(process.env.FLOW_MAX_USD ?? 500),
};

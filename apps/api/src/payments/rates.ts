import { ServiceUnavailableException } from '@nestjs/common';
import { parseRateMicro, type KesRate } from '@sidequest/shared';

/** Where checkout gets the KES/USD rate. Swap the implementation without touching orders. */
export interface RateProvider {
  kesPerUsd(): Promise<KesRate>;
}

/**
 * open.er-api.com: free, no API key, updates daily. Cached for 10 minutes; on an outage the last
 * good rate is used for up to 6 hours, then checkout in KES is refused (USDC prices still work).
 */
export class OpenErApiRates implements RateProvider {
  private cached?: KesRate;
  private inflight?: Promise<KesRate>;

  constructor(private readonly url = process.env.KES_RATE_URL ?? 'https://open.er-api.com/v6/latest/USD') {}

  async kesPerUsd(): Promise<KesRate> {
    const age = this.cached ? Date.now() - this.cached.fetchedAt.getTime() : Infinity;
    if (this.cached && age < 10 * 60_000) return this.cached;
    this.inflight ??= this.fetchRate().finally(() => (this.inflight = undefined));
    try {
      return await this.inflight;
    } catch {
      if (this.cached && age < 6 * 3_600_000) return this.cached;
      throw new ServiceUnavailableException('The KES exchange rate is unavailable right now. Try again shortly.');
    }
  }

  private async fetchRate(): Promise<KesRate> {
    const res = await fetch(this.url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`rate source answered ${res.status}`);
    const body = (await res.json()) as { result?: string; rates?: Record<string, number> };
    const kes = body.rates?.KES;
    if (body.result !== 'success' || typeof kes !== 'number' || !(kes > 1 && kes < 10_000)) throw new Error('rate source returned no KES rate');
    this.cached = { kesPerUsdMicro: parseRateMicro(kes), source: 'open.er-api.com', fetchedAt: new Date() };
    return this.cached;
  }
}

/** A fixed rate from KES_PER_USD_FIXED. For tests and local demos only; the source is labelled "fixed". */
export class FixedRates implements RateProvider {
  constructor(private readonly kesPerUsdValue: string) {}
  async kesPerUsd(): Promise<KesRate> {
    return { kesPerUsdMicro: parseRateMicro(this.kesPerUsdValue), source: 'fixed (KES_PER_USD_FIXED)', fetchedAt: new Date() };
  }
}

export function rateProviderFromEnv(): RateProvider {
  const fixed = process.env.KES_PER_USD_FIXED;
  return fixed ? new FixedRates(fixed) : new OpenErApiRates();
}

export const RATE_PROVIDER = Symbol('RATE_PROVIDER');

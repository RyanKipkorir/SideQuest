import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Phase 6 monitoring, in process: one JSON log line per request (method, route pattern, status, ms; never
 * the query string, body or token), a warning for slow or failing requests, and rolling counters that staff
 * read at GET /v1/admin/metrics. Render keeps the logs; alerts come from Render's health check on /health.
 */
const SLOW_MS = 1500;
const SAMPLE = 2000;

const started = Date.now();
const durations: number[] = [];
const byClass: Record<string, number> = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
const byRoute = new Map<string, { count: number; errors: number; totalMs: number; maxMs: number }>();
const limited = new Map<string, number>();
let total = 0;

const log = new Logger('http');

function pct(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

export const metrics = {
  record(route: string, status: number, ms: number) {
    total += 1;
    byClass[`${Math.floor(status / 100)}xx`] = (byClass[`${Math.floor(status / 100)}xx`] ?? 0) + 1;
    durations.push(ms);
    if (durations.length > SAMPLE) durations.shift();
    const r = byRoute.get(route) ?? { count: 0, errors: 0, totalMs: 0, maxMs: 0 };
    r.count += 1;
    r.totalMs += ms;
    r.maxMs = Math.max(r.maxMs, ms);
    if (status >= 500) r.errors += 1;
    byRoute.set(route, r);
  },
  rateLimited(route: string) {
    limited.set(route, (limited.get(route) ?? 0) + 1);
  },
  snapshot() {
    const sorted = [...durations].sort((a, b) => a - b);
    return {
      upSeconds: Math.round((Date.now() - started) / 1000),
      requests: total,
      byStatus: { ...byClass },
      latencyMs: { p50: pct(sorted, 50), p95: pct(sorted, 95), p99: pct(sorted, 99), sample: sorted.length },
      rateLimited: Object.fromEntries(limited),
      slowestRoutes: [...byRoute.entries()]
        .map(([route, r]) => ({ route, count: r.count, errors: r.errors, avgMs: Math.round(r.totalMs / r.count), maxMs: Math.round(r.maxMs) }))
        .sort((a, b) => b.avgMs - a.avgMs)
        .slice(0, 15),
    };
  },
};

/** Express middleware: times every request and logs it when the response finishes. */
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const t0 = performance.now();
  res.on('finish', () => {
    const ms = performance.now() - t0;
    // The matched route pattern (/v1/quests/chain/:id), so ids and usernames stay out of logs and counters.
    const pattern = (req.route as { path?: string } | undefined)?.path;
    const route = `${req.method} ${pattern ? req.baseUrl + pattern : 'unmatched'}`;
    metrics.record(route, res.statusCode, ms);
    if (route.startsWith('GET /health')) return;
    const line = JSON.stringify({ route, status: res.statusCode, ms: Math.round(ms) });
    if (res.statusCode >= 500 || ms > SLOW_MS) log.warn(line);
    else log.log(line);
  });
  next();
}

import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { metrics } from './metrics';

/**
 * Phase 6 rate limits. Fixed windows kept in memory: right for one API instance (Render free plan). With
 * more instances each one counts on its own, so the real limit becomes N times this; move the counters to
 * Postgres or Redis before scaling out.
 *
 * Two checks per request:
 * - per client and route: `@RateLimit({ limit, windowSec })`, default 120 a minute. The client is the
 *   token's `sub` when there is one (read without verifying: a forged sub only splits the caller's own
 *   counters, and the per-IP ceiling still applies), else the IP.
 * - per IP across the whole API: 600 a minute, so many fake subs from one address still hit a wall.
 *
 * `@RateLimit(false)` exempts a route: SOS and health checks must never be refused for being busy.
 */
export type RateLimitOptions = { limit: number; windowSec: number } | false;
const KEY = 'sidequest:rate-limit';
export const RateLimit = (options: RateLimitOptions) => SetMetadata(KEY, options);

/** RATE_LIMIT_MULTIPLIER scales every limit (tests use 100; production leaves it unset). */
const SCALE = Math.max(1, Number(process.env.RATE_LIMIT_MULTIPLIER) || 1);
const DEFAULT = { limit: 120, windowSec: 60 };
const PER_IP = { limit: 600 * SCALE, windowSec: 60 };

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();
let lastPrune = Date.now();

function hit(key: string, limit: number, windowSec: number, now: number): { ok: boolean; retryAfter: number; remaining: number } {
  if (now - lastPrune > 60_000) {
    for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
    lastPrune = now;
  }
  let w = windows.get(key);
  if (!w || w.resetAt <= now) {
    w = { count: 0, resetAt: now + windowSec * 1000 };
    windows.set(key, w);
  }
  w.count += 1;
  return { ok: w.count <= limit, retryAfter: Math.ceil((w.resetAt - now) / 1000), remaining: Math.max(0, limit - w.count) };
}

/** The token's `sub`, hashed, without verifying the token (keying only; auth is checked later). */
function subjectOf(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  const payload = header.slice(7).split('.')[1];
  if (!payload) return null;
  try {
    const sub = (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: unknown }).sub;
    return typeof sub === 'string' && sub.length < 200 ? createHash('sha256').update(sub).digest('hex').slice(0, 24) : null;
  } catch {
    return null;
  }
}

/** For tests: forget every counter. */
export function resetRateLimits() {
  windows.clear();
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http') return true;
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(KEY, [ctx.getHandler(), ctx.getClass()]);
    if (options === false) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const now = Date.now();
    const ip = req.ip ?? 'unknown';

    const perIp = hit(`ip:${ip}`, PER_IP.limit, PER_IP.windowSec, now);
    const { limit, windowSec } = options ?? DEFAULT;
    const route = `${ctx.getClass().name}.${ctx.getHandler().name}`;
    const who = subjectOf(req) ?? `ip:${ip}`;
    const perRoute = hit(`${route}:${who}`, limit * SCALE, windowSec, now);

    res.setHeader('RateLimit-Limit', String(limit * SCALE));
    res.setHeader('RateLimit-Remaining', String(perRoute.remaining));
    if (perIp.ok && perRoute.ok) return true;

    const retryAfter = perRoute.ok ? perIp.retryAfter : perRoute.retryAfter;
    res.setHeader('Retry-After', String(retryAfter));
    metrics.rateLimited(route);
    throw new HttpException({ statusCode: 429, message: `Too many requests. Try again in ${retryAfter} s.` }, HttpStatus.TOO_MANY_REQUESTS);
  }
}

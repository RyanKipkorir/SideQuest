import { BadRequestException, ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type pg from 'pg';

/**
 * Runs `fn` once per (user, route, Idempotency-Key). A retry with the same key and body gets the stored
 * response; the same key with a different body is refused. Must run inside the caller's transaction,
 * so the key and the change commit together.
 */
export async function idempotent<T>(
  c: pg.PoolClient,
  userId: string,
  route: string,
  key: string | undefined,
  body: unknown,
  fn: () => Promise<T>,
): Promise<T> {
  if (!key || key.length < 8 || key.length > 128) throw new BadRequestException('Send an Idempotency-Key header (8–128 characters).');
  const hash = createHash('sha256').update(JSON.stringify(body ?? {})).digest('hex');
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO idempotency_keys (user_id, key, route, request_hash, locked_until) VALUES ($1, $2, $3, $4, now() + interval '1 minute')
     ON CONFLICT (user_id, route, key) DO NOTHING RETURNING id`,
    [userId, key, route, hash],
  );
  if (!rows[0]) {
    const { rows: prev } = await c.query<{ request_hash: string; response_body: T | null }>(
      `SELECT request_hash, response_body FROM idempotency_keys WHERE user_id = $1 AND route = $2 AND key = $3`,
      [userId, route, key],
    );
    if (prev[0]?.request_hash !== hash) throw new UnprocessableEntityException('This Idempotency-Key was used for a different request.');
    if (prev[0].response_body == null) throw new ConflictException('The same request is still being processed.');
    return prev[0].response_body;
  }
  const result = await fn();
  await c.query(`UPDATE idempotency_keys SET response_status = 201, response_body = $2, locked_until = NULL WHERE id = $1`, [
    rows[0].id,
    JSON.stringify(result),
  ]);
  return result;
}

import { Logger } from '@nestjs/common';
import type { Queryable } from '../db/db.service';

const log = new Logger('Push');
const ENDPOINT = 'https://exp.host/--/api/v2/push/send';

export type PushMessage = { title: string; body: string; data?: Record<string, unknown>; channelId?: string; priority?: 'default' | 'normal' | 'high' };

/**
 * Sends an Expo push to every active device of these users. Best effort: returns how many devices Expo
 * accepted. Tokens Expo reports as DeviceNotRegistered are disabled. EXPO_ACCESS_TOKEN is sent only if set
 * (needed when enhanced push security is on for the project). PUSH_DISABLED=true turns sending off (tests).
 */
export async function pushToUsers(db: Queryable, userIds: string[], msg: PushMessage): Promise<number> {
  if (!userIds.length || process.env.PUSH_DISABLED === 'true') return 0;
  const { rows } = await db.query<{ token: string }>(`SELECT token FROM push_tokens WHERE user_id = ANY($1) AND disabled_at IS NULL`, [userIds]);
  if (!rows.length) return 0;
  const messages = rows.map((r) => ({ to: r.token, sound: 'default', priority: msg.priority ?? 'high', ...msg }));
  let accepted = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(process.env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { data?: { status: string; details?: { error?: string } }[] };
      for (const [j, t] of (body.data ?? []).entries()) {
        if (t.status === 'ok') accepted++;
        else if (t.details?.error === 'DeviceNotRegistered') {
          await db.query(`UPDATE push_tokens SET disabled_at = now() WHERE token = $1`, [batch[j].to]);
        }
      }
    } catch (err) {
      log.warn(`Push failed: ${(err as Error).message}`);
    }
  }
  return accepted;
}

import type { Queryable } from '../db/db.service';
import { writeOutbox } from '../db/db.service';

/**
 * In-app notification plus an outbox event in the same transaction. Push (players) and SMS/WhatsApp
 * (merchants) senders read the outbox; they are not built yet, so today notifications are in-app only.
 */
export async function notify(
  c: Queryable,
  to: { userId: string } | { merchantId: string },
  n: { kind: string; title: string; body?: string; data?: Record<string, unknown> },
) {
  const userId = 'userId' in to ? to.userId : null;
  const merchantId = 'merchantId' in to ? to.merchantId : null;
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO notifications (user_id, merchant_id, kind, title, body, data) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, merchantId, n.kind, n.title, n.body ?? '', JSON.stringify(n.data ?? {})],
  );
  await writeOutbox(c, {
    aggregateType: userId ? 'user' : 'merchant',
    aggregateId: (userId ?? merchantId)!,
    type: 'notification.created',
    payload: { notificationId: rows[0].id, kind: n.kind },
  });
}

import type { Kysely } from 'kysely';
import type { ChannelTables, StoredPushTarget } from '../types';

// Every browser that asked for notices, oldest first.
export async function readPushSubscriptions(
  db: Kysely<unknown>,
): Promise<readonly StoredPushTarget[]> {
  const rows = await db
    .$extendTables<ChannelTables>()
    .selectFrom('push_subscriptions')
    .leftJoin('client_locks', 'client_locks.identity_id', 'push_subscriptions.identity_id')
    .select([
      'endpoint',
      'p256dh',
      'auth',
      'push_subscriptions.generation',
      'client_locks.idle_ms',
      'client_locks.is_manual',
    ])
    .orderBy('created_at')
    .orderBy('endpoint')
    .execute();

  return rows.map((row) => {
    const target = {
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      generation: row.generation,
    };

    return row.idle_ms !== null || row.is_manual === 1
      ? Object.assign(target, { isPrivate: true })
      : target;
  });
}

import type { Kysely } from 'kysely';
import type { ChannelTables, StoredPushTarget } from '../types';

// Every browser that asked for notices, oldest first.
export async function readPushSubscriptions(
  db: Kysely<unknown>,
): Promise<readonly StoredPushTarget[]> {
  const rows = await db
    .$extendTables<ChannelTables>()
    .selectFrom('push_subscriptions')
    .select(['endpoint', 'p256dh', 'auth', 'generation'])
    .orderBy('created_at')
    .orderBy('endpoint')
    .execute();

  return rows.map((row) => ({
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    generation: row.generation,
  }));
}

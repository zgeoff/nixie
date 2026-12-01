import type { Transaction } from 'kysely';
import type { ChannelTables, StoredPushTarget } from '../types';

export async function removePushSubscription(
  tx: Transaction<unknown>,
  target: StoredPushTarget,
): Promise<void> {
  await tx
    .$extendTables<ChannelTables>()
    .deleteFrom('push_subscriptions')
    .where('endpoint', '=', target.endpoint)
    .where('generation', '=', target.generation)
    .execute();
}

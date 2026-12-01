import type { Transaction } from 'kysely';
import type { ChannelTables } from '../types';

export async function removePushSubscription(
  tx: Transaction<unknown>,
  endpoint: string,
): Promise<void> {
  await tx
    .$extendTables<ChannelTables>()
    .deleteFrom('push_subscriptions')
    .where('endpoint', '=', endpoint)
    .execute();
}

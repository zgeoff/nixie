import type { Transaction } from 'kysely';
import type { ChannelTables, PushTarget } from '../types';

export async function removePushSubscription(
  tx: Transaction<unknown>,
  target: PushTarget,
): Promise<void> {
  await tx
    .$extendTables<ChannelTables>()
    .deleteFrom('push_subscriptions')
    .where('endpoint', '=', target.endpoint)
    .where('p256dh', '=', target.p256dh)
    .where('auth', '=', target.auth)
    .execute();
}

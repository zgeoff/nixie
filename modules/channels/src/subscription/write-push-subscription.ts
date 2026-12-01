import type { Transaction } from 'kysely';
import type { ChannelTables, PushTarget } from '../types';

export interface NewPushSubscription extends PushTarget {
  readonly identityID: string;
  readonly nowMs: number;
}

// Stores the subscription of a session's browser. A browser that subscribes again, or under another
// session, replaces its row, because the endpoint names the browser, and the row takes a new generation.
export async function writePushSubscription(
  tx: Transaction<unknown>,
  subscription: NewPushSubscription,
): Promise<void> {
  const values = {
    endpoint: subscription.endpoint,
    identity_id: subscription.identityID,
    p256dh: subscription.p256dh,
    auth: subscription.auth,
    generation: crypto.randomUUID(),
    created_at: subscription.nowMs,
  };

  await tx
    .$extendTables<ChannelTables>()
    .insertInto('push_subscriptions')
    .values(values)
    .onConflict((conflict) => conflict.column('endpoint').doUpdateSet(values))
    .execute();
}

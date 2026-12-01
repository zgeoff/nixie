import type { Transaction } from 'kysely';
import type { ChannelTables } from '../types';

// Keeps a session's subscriptions in step with the session, in the transaction that ends it, so a
// revoked or signed-out browser gets no more notices. The server adds it to the session hooks.
export function buildPushSessionHook() {
  return {
    onRevoked: async (tx: Transaction<unknown>, identityID: string): Promise<void> => {
      await tx
        .$extendTables<ChannelTables>()
        .deleteFrom('push_subscriptions')
        .where('identity_id', '=', identityID)
        .execute();
    },
  };
}

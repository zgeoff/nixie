import { withWriteTransaction } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import type { PushTarget } from '../types';
import { readPushSubscriptions } from './read-push-subscriptions';
import { removePushSubscription } from './remove-push-subscription';

// The notifier's view of the stored subscriptions: it reads every one and removes the ones that a
// push service says are gone.
export interface PushSubscriptions {
  readonly read: () => Promise<readonly PushTarget[]>;
  readonly remove: (endpoint: string) => Promise<void>;
}

export function createPushSubscriptions(
  writer: Pick<Writer, 'commits' | 'db' | 'epoch'>,
): PushSubscriptions {
  return {
    read: () => readPushSubscriptions(writer.db),
    remove: (endpoint) =>
      withWriteTransaction(writer, (tx) => removePushSubscription(tx, endpoint)),
  };
}

import { withWriteTransaction } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import type { StoredPushTarget } from '../types';
import { readPushSubscriptions } from './read-push-subscriptions';
import { removePushSubscription } from './remove-push-subscription';

// The notifier's view of the stored subscriptions: it reads every one and removes the ones that a
// push service says are gone. A removal names the generation of the row it read, so an answer about an old subscription
// never deletes the row that replaced it under the same endpoint, even when the keys are the same.
export interface PushSubscriptions {
  readonly read: () => Promise<readonly StoredPushTarget[]>;
  readonly remove: (target: StoredPushTarget) => Promise<void>;
}

export function createPushSubscriptions(
  writer: Pick<Writer, 'commits' | 'db' | 'epoch'>,
): PushSubscriptions {
  return {
    read: () => readPushSubscriptions(writer.db),
    remove: (target) => withWriteTransaction(writer, (tx) => removePushSubscription(tx, target)),
  };
}

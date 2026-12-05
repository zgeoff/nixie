import type { LiveTopic } from '@heynixie/contract';
import type { Transaction } from 'kysely';
import type { Writer } from '../types';
import { requireWriterEpoch } from '../writer/require-writer-epoch';
import { createChangedEvent } from './changed-event';
import { commitEvent } from './commit-event';
import { pendingCommitHooks } from './pending-commit-hooks';
import { pendingRecords } from './pending-records';
import { pendingTopics } from './pending-topics';
import { recordsEvent } from './records-event';

// the transaction that withWriteTransaction passes to its callback
export type WriteTransaction = Transaction<unknown>;

// A check that a change runs inside its own write transaction, so a state that moves between the
// check and the change, such as a device that is revoked, still stops the change. False refuses it.
export type WriteGuard = (tx: WriteTransaction) => Promise<boolean>;

export async function withWriteTransaction<T>(
  writer: Pick<Writer, 'commits' | 'db' | 'epoch'>,
  fn: (tx: WriteTransaction) => Promise<T>,
): Promise<T> {
  let topics = new Set<LiveTopic>();

  let hooks: (() => void)[] = [];
  let records = { count: 0 };

  const result = await writer.db.transaction().execute(async (tx) => {
    topics = pendingTopics.open(tx);
    hooks = pendingCommitHooks.open(tx);
    records = pendingRecords.open(tx);

    await requireWriterEpoch(tx, writer.epoch);

    return fn(tx);
  });

  // the transaction has committed, so its readers wake even when a hook throws
  try {
    for (const hook of hooks) {
      hook();
    }
  } finally {
    writer.commits.dispatchEvent(new Event(commitEvent));

    if (records.count > 0) {
      writer.commits.dispatchEvent(new Event(recordsEvent));
    }

    if (topics.size > 0) {
      writer.commits.dispatchEvent(createChangedEvent([...topics]));
    }
  }

  return result;
}

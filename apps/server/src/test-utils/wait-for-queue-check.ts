import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { queueCheckTaskID } from '../queue/queue-check-task-id';
import type { TestRecord } from './types';

// The startup action reaches every action fault point. Wait for its task to acknowledge the
// outcome too, so the last queue-check step cannot race a test's first message for a log sequence.
export async function waitForQueueCheck(
  readRecords: () => Promise<readonly TestRecord[]>,
  timeoutMs: number,
): Promise<void> {
  await waitForCondition(
    async () => {
      const records = await readRecords();

      const started = records.findLast((record) => record.kind === 'server.started');

      if (started === undefined) {
        return false;
      }

      const outcome = records.find(
        (record) =>
          record.sequence > started.sequence &&
          record.kind === 'action.outcome' &&
          record.thread === queueCheckTaskID,
      );

      if (outcome === undefined) {
        return false;
      }

      return records.some((record) => {
        if (
          record.sequence <= outcome.sequence ||
          record.thread !== queueCheckTaskID ||
          record.kind !== 'task.step_committed'
        ) {
          return false;
        }

        const cursor = record.payload['readCursor'];

        invariant(typeof cursor === 'number', 'a committed queue check must have a read cursor');

        return cursor >= outcome.sequence;
      });
    },
    { timeoutMs },
  );
}

import type { LogRecord } from '@heynixie/log/records';
import { isBriefRecord } from '@heynixie/tasks/task';
import { inboxBatchLimit } from '../inbox/inbox-batch-limit';
import { isInOpeningStatus } from '../inbox/is-in-opening-status';

// The records that one turn renders. A brief ends its batch, so the model acts on its work before
// it reads a message that landed behind it, and the next turn renders the rest.
export function pickTurnInbox(
  inbox: readonly LogRecord[],
  surroundingsVersion?: number | string,
): readonly LogRecord[] {
  let count = 0;
  const batch: LogRecord[] = [];

  for (const record of inbox) {
    if (!isInOpeningStatus(record, surroundingsVersion)) {
      if (count === inboxBatchLimit) {
        break;
      }

      count += 1;
    }

    batch.push(record);

    if (isBriefRecord(record)) {
      break;
    }
  }

  return batch;
}

import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';

// Voids the reply at the sequence, as a turn that dropped it does.
export async function writeReplyVoidedRecord(log: Log, replySequence: number): Promise<number> {
  const [record] = await writeRecords(log, [
    {
      kind: 'model.reply_voided',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { replySequence, runID: 'conversation:1@1', reason: 'turn_dropped' },
    },
  ]);

  invariant(record, 'the log wrote no model.reply_voided record');

  return record.sequence;
}

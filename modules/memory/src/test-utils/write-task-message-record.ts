import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';

export interface TaskMessageRecord {
  // the thread that holds the message
  readonly thread: string;
  readonly from: string;
  readonly body: string;
}

export async function writeTaskMessageRecord(
  log: Log,
  message: TaskMessageRecord,
): Promise<number> {
  const [record] = await writeRecords(log, [
    {
      kind: 'task_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: message.thread,
      payload: {
        messageID: 'r8d2',
        from: message.from,
        to: message.thread,
        kind: 'report',
        replyTo: null,
        onBehalfOf: [],
        hop: 1,
        hopLimit: 6,
        wake: true,
        woke: true,
        opensWait: false,
        source: `task:${message.from}`,
      },
      erasable: { body: message.body },
    },
  ]);

  invariant(record, 'the log wrote no task_message record');

  return record.sequence;
}

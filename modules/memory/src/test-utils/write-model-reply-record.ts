import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';

export interface ModelReplyRecord {
  readonly thread: string;
  readonly text: string;
}

export async function writeModelReplyRecord(log: Log, reply: ModelReplyRecord): Promise<number> {
  const [record] = await writeRecords(log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: reply.thread,
      payload: { messageID: 'msg_test', model: 'claude-opus-5-5', profile: 'conversation' },
      erasable: { text: reply.text },
    },
  ]);

  invariant(record, 'the log wrote no model.reply record');

  return record.sequence;
}

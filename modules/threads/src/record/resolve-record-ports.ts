import type { FeatureKit, ReadTx } from '@heynixie/kernel';
import type { ThreadsService } from '../service/types.ts';
import type { AnyMessageType, ThreadsScope } from '../types.ts';
import { readRecordMessages } from './read-record-messages.ts';
import type { RecordedMessage } from './types.ts';

export function resolveRecordPorts(
  kit: Pick<FeatureKit<ThreadsScope>, 'readPort'>,
  readTypes: () => ReadonlyMap<string, AnyMessageType>,
): Pick<ThreadsService, 'readRecord' | 'readRecordedMessage'> {
  return {
    readRecord: kit.readPort((tx, threadID, query) =>
      readRecordMessages(tx, { threadID, query }, readTypes()),
    ),
    readRecordedMessage: kit.readPort((tx, messageID) =>
      readRecordedMessage(tx, messageID, readTypes()),
    ),
  };
}

async function readRecordedMessage(
  tx: ReadTx<ThreadsScope>,
  messageID: string,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<RecordedMessage | null> {
  const row = await tx.db
    .selectFrom('threads_messages')
    .select('thread_id')
    .where('message_id', '=', messageID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const [message] = await readRecordMessages(
    tx,
    { threadID: row.thread_id, query: { messageID, limit: 1, omitsReferenceTypes: true } },
    types,
  );

  return message ?? null;
}

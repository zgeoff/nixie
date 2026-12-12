import type { Log, LogTables } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { z } from 'zod';

export interface MessageSpan {
  readonly start: number;
  readonly end: number;
  readonly source: 'typed' | 'pasted' | 'dropped' | 'dictated' | 'unknown';
}

export interface OwnerMessage {
  readonly sequence: number;
  readonly text: string;
  readonly spans: readonly MessageSpan[];
  readonly sentAt: number;
  readonly timeZone: string | null;
}

export interface OwnerMessageQuery {
  readonly thread: string;
  readonly limit: number;
}

const spanSource = z.enum(['typed', 'pasted', 'dropped', 'dictated', 'unknown']);
const messageSpan = z.object({ start: z.int(), end: z.int(), source: spanSource });
const messageFields = z.object({ text: z.string(), spans: z.array(messageSpan) });

export async function readOwnerMessages(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  query: OwnerMessageQuery,
): Promise<readonly OwnerMessage[]> {
  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('sequence')
    .where('kind', '=', 'owner_message')
    .where('thread', '=', query.thread)
    .orderBy('sequence', 'desc')
    .limit(query.limit)
    .execute();

  const messages = await Promise.all(
    rows.map(async (row) => {
      const [entry] = await readRecords(log, { afterSequence: row.sequence - 1, limit: 1 });

      const record = entry?.record;

      if (record?.erasable.status !== 'readable') {
        return null;
      }

      const fields = messageFields.parse(record.erasable.fields);

      return {
        sequence: row.sequence,
        text: fields.text,
        spans: fields.spans,
        sentAt: record.recordedAt.getTime(),
        timeZone: ownerMessageCodec.tryDecodePartial(record.payload)?.timeZone ?? null,
      };
    }),
  );

  return messages.filter((message) => message !== null);
}

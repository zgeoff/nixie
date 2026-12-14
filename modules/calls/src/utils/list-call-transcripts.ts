import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { TasksTables } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { CallsTables } from '../types';

interface Interval {
  readonly from: number | null;
  readonly to: number | null;
  readonly after: number;
  readonly newest: boolean;
  readonly limit: number;
}

export async function listCallTranscripts(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  range: Interval,
) {
  const db = log.writer.db.$extendTables<CallsTables & TasksTables>();
  const comparison = range.newest ? '<' : '>';
  const direction = range.newest ? 'desc' : 'asc';

  const rows = await db
    .selectFrom('calls')
    .select(['task_id', 'connected_at', 'ended_at', 'updated_sequence'])
    .where('state', '=', 'ended')
    .where('connected_at', 'is not', null)
    .where('ended_at', 'is not', null)
    .$if(range.from !== null, (query) => query.where('ended_at', '>', range.from ?? 0))
    .$if(range.to !== null, (query) => query.where('connected_at', '<', range.to ?? 0))
    .$if(range.after !== 0, (query) => query.where('updated_sequence', comparison, range.after))
    .orderBy('updated_sequence', direction)
    .limit(range.limit)
    .execute();

  if (rows.length === 0) {
    return [];
  }

  const messages = await db
    .selectFrom('task_messages')
    .select(['from_task', 'sent_sequence'])
    .where('kind', '=', 'report')
    .where('to_task', '=', conversationTaskID)
    .where(
      'from_task',
      'in',
      rows.map((row) => row.task_id),
    )
    .execute();

  const summaries = new Map<string, { body: string; sequence: number }>();

  if (messages.length > 0) {
    const threads = new Map(messages.map((message) => [message.sent_sequence, message.from_task]));

    const reports = await readRecords(log, {
      afterSequence: 0,
      sequences: [...threads.keys()],
      kinds: ['task_message'],
      thread: conversationTaskID,
      limit: threads.size,
    });

    for (const report of reports) {
      const record = report.record;
      const body = record.erasable.status === 'readable' ? record.erasable.fields['body'] : null;
      const thread = threads.get(record.sequence);

      if (thread !== undefined && typeof body === 'string') {
        summaries.set(thread, { body, sequence: record.sequence });
      }
    }
  }

  return rows.flatMap((row) =>
    row.connected_at === null || row.ended_at === null
      ? []
      : [
          {
            thread: row.task_id,
            sequence: row.updated_sequence,
            start: row.connected_at,
            end: row.ended_at,
            summary: summaries.get(row.task_id)?.body ?? null,
            summarySequence: summaries.get(row.task_id)?.sequence ?? null,
          },
        ],
  );
}

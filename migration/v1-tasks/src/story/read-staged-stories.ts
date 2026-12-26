import type { StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import type { TaskStory, V1TaskRow } from '../types';

// What each task heard and last reported, from the staged history, so a text that v1 forgot stays out.
// The first message to a task that someone started is its brief, and its creation holds its name.
export function readStagedStories(
  source: V1Source,
  target: StagedStore,
  tasks: readonly V1TaskRow[],
): Promise<ReadonlyMap<string, TaskStory>> {
  const rows = source
    .all('SELECT from_task, to_task, kind, sent_sequence FROM task_messages ORDER BY sent_sequence')
    .map((row) => ({
      from: isRecord(row) ? row['from_task'] : null,
      to: isRecord(row) ? row['to_task'] : null,
      kind: isRecord(row) ? row['kind'] : null,
      sequence: isRecord(row) ? Number(row['sent_sequence']) : 0,
    }));

  return target.read(async (tx, log) => {
    const stories = new Map<string, TaskStory>();

    const readField = async (sequence: number, field: string) => {
      const read = await log.readPayload(tx, target.eventIDOf(sequence));

      const fields = read.kind === 'present' ? read.payload['fields'] : null;
      const value = isRecord(fields) ? fields[field] : null;

      return typeof value === 'string' ? value : null;
    };

    for (const task of tasks) {
      const isStarted = task.started_by !== null;
      const received = rows.filter((row) => row.to === task.task_id);
      const brief = isStarted ? received.at(0) : undefined;
      const heard = received.filter((row) => row !== brief);
      const report = rows.findLast((row) => row.from === task.task_id && row.kind === 'report');
      const said = [...heard, ...(report === undefined ? [] : [report])];
      const entries: TaskStory['entries'][number][] = [];

      for (const row of said.toSorted((first, second) => first.sequence - second.sequence)) {
        const text = await readField(row.sequence, 'body');
        const envelope = await log.readEnvelope(tx, target.eventIDOf(row.sequence));

        if (text !== null && envelope !== undefined) {
          entries.push({ atMs: envelope.atMs, from: toSpeaker(row, report), text });
        }
      }

      stories.set(task.task_id, {
        name: isStarted ? await readField(task.created_sequence, 'name') : null,
        brief: brief === undefined ? null : await readField(brief.sequence, 'body'),
        entries,
      });
    }

    return stories;
  });
}

interface MessageRow {
  readonly from: unknown;
  readonly to: unknown;
  readonly kind: unknown;
  readonly sequence: number;
}

function toSpeaker(row: MessageRow, report: MessageRow | undefined): string {
  if (row === report) {
    return 'your last report';
  }

  return row.from === 'conversation'
    ? 'from the conversation'
    : `from the task ${String(row.from)}`;
}

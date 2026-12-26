import type { StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { parseJson } from '../definition/parse-json';
import type { TaskStory, V1TaskRow } from '../types';

// Where v1 sealed one text: a field of the record at a sequence.
interface TextPlace {
  readonly sequence: number;
  readonly field: string;
}

// What each task heard and last reported, from the staged history, so a text that v1 forgot stays out.
export function readStagedStories(
  source: V1Source,
  target: StagedStore,
  tasks: readonly V1TaskRow[],
): Promise<ReadonlyMap<string, TaskStory>> {
  const messages = readMessages(source);
  const records = readTaskRecords(source);

  return target.read(async (tx, log) => {
    const stories = new Map<string, TaskStory>();

    const readField = async (text: TextPlace) => {
      const read = await log.readPayload(tx, target.eventIDOf(text.sequence));

      const fields = read.kind === 'present' ? read.payload['fields'] : null;
      const value = isRecord(fields) ? fields[text.field] : null;

      return typeof value === 'string' ? value : null;
    };

    for (const task of tasks) {
      const isStarted = task.started_by !== null;
      const own = records.filter((record) => record.thread === task.task_id);
      const received = messages.filter((message) => message.to === task.task_id);
      const brief = isStarted ? pickBrief(task, own, received) : null;
      const entries: TaskStory['entries'][number][] = [];

      for (const said of collectSaid(own, received, brief)) {
        const text = await readField(said);
        const envelope = await log.readEnvelope(tx, target.eventIDOf(said.sequence));

        if (text !== null && envelope !== null) {
          entries.push({ atMs: envelope.atMs, from: said.from, text });
        }
      }

      stories.set(task.task_id, {
        name: isStarted
          ? await readField({ sequence: task.created_sequence, field: 'name' })
          : null,
        brief: brief === null ? null : await readField(brief),
        entries,
      });
    }

    return stories;
  });
}

interface MessageRow {
  readonly id: unknown;
  readonly from: unknown;
  readonly to: unknown;
  readonly sequence: number;
}

function readMessages(source: V1Source): readonly MessageRow[] {
  return source
    .all('SELECT message_id, from_task, to_task, sent_sequence FROM task_messages')
    .flatMap((row) =>
      isRecord(row)
        ? [
            {
              id: row['message_id'],
              from: row['from_task'],
              to: row['to_task'],
              sequence: Number(row['sent_sequence']),
            },
          ]
        : [],
    );
}

interface TaskRecord {
  readonly thread: unknown;
  readonly kind: unknown;
  readonly sequence: number;
  readonly payload: Record<string, unknown>;
}

// v1 keeps your own messages to a task, and the end of each of its runs, on the task's thread.
function readTaskRecords(source: V1Source): readonly TaskRecord[] {
  return source
    .all(
      `SELECT sequence, kind, thread, payload FROM records
        WHERE kind IN ('task.created', 'owner_message', 'task.run_ended') ORDER BY sequence`,
    )
    .flatMap((row) => {
      const payload = isRecord(row) ? parseJson(String(row['payload'])) : null;

      return isRecord(row) && isRecord(payload)
        ? [{ thread: row['thread'], kind: row['kind'], sequence: Number(row['sequence']), payload }]
        : [];
    });
}

// The creation names the message that holds the brief, and an older one holds the brief itself. No other
// message counts as one, even when v1 no longer holds the brief.
function pickBrief(
  task: V1TaskRow,
  own: readonly TaskRecord[],
  received: readonly MessageRow[],
): TextPlace | null {
  const created = own.find((record) => record.sequence === task.created_sequence);
  const messageID = created?.payload['briefMessageID'];

  if (messageID === undefined) {
    return { sequence: task.created_sequence, field: 'brief' };
  }

  const sent = received.find((message) => message.id === messageID);

  return sent === undefined ? null : { sequence: sent.sequence, field: 'body' };
}

interface Said extends TextPlace {
  readonly from: string;
}

// v1 ends each run with its report, also one that went to nobody. A run with nothing to do has none.
function collectSaid(
  own: readonly TaskRecord[],
  received: readonly MessageRow[],
  brief: TextPlace | null,
): readonly Said[] {
  const report = own.findLast(
    (record) => record.kind === 'task.run_ended' && record.payload['cause'] !== 'no_work',
  );

  const said = [
    ...received
      .filter((message) => message.sequence !== brief?.sequence)
      .map((message) => ({
        sequence: message.sequence,
        field: 'body',
        from:
          message.from === 'conversation'
            ? 'from the conversation'
            : `from the task ${String(message.from)}`,
      })),
    ...own
      .filter((record) => record.kind === 'owner_message')
      .map((record) => ({ sequence: record.sequence, field: 'text', from: 'from your human' })),
    ...(report === undefined
      ? []
      : [{ sequence: report.sequence, field: 'body', from: 'your last report' }]),
  ];

  return said.toSorted((first, second) => first.sequence - second.sequence);
}

import { EVENTS_OWNER } from '@heynixie/events';
import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { WAIT_KINDS, parseWaitClear, parseWaitSetPayload } from '@heynixie/threads/import';
import { parseRepeatClear } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import type { StagedTask } from './collect-task-mismatches';

const CREATED_KIND = 'tasks.created';
const REPEAT_ARMED_KIND = 'timers.repeat-armed';

// Every task in the staged log, with what each waits for and where its times count from. A wait names
// its task as its key, and a repeat's own key starts with its wait's ID.
export async function readStagedTasks(
  tx: ReadTransaction,
  log: EventLog,
): Promise<readonly StagedTask[]> {
  const created = await readRows(tx, CREATED_KIND);
  const waits = await readRows(tx, WAIT_KINDS.set);
  const repeats = await readRows(tx, REPEAT_ARMED_KIND);

  const set = waits.map((wait) => ({
    eventID: wait.eventID,
    subjectID: wait.subjectID,
    clear: pickWaitClear(wait.clear),
  }));

  const tasks: StagedTask[] = [];

  for (const task of created) {
    const own = set.filter((wait) => wait.clear.key === task.subjectID);
    const asked: unknown[] = [];

    for (const wait of own) {
      const read = await log.readPayload(tx, wait.eventID);

      asked.push({
        on: wait.clear.on,
        match: read.kind === 'present' ? parseWaitSetPayload(read.payload).match : null,
      });
    }

    const armed = repeats.find((repeat) =>
      own.some((wait) => repeat.subjectID.startsWith(`time/${wait.subjectID}/`)),
    );

    tasks.push({
      taskID: task.subjectID,
      clear: task.clear,
      waits: asked,
      afterMs: armed === undefined ? null : pickAfterMs(armed.clear),
    });
  }

  return tasks;
}

interface StagedRow {
  readonly eventID: string;
  readonly subjectID: string;
  readonly clear: unknown;
}

async function readRows(tx: ReadTransaction, kind: string): Promise<readonly StagedRow[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .where('kind', '=', kind)
    .orderBy('seq')
    .select(['event_id', 'subject_id', 'clear'])
    .execute();

  return rows.map((row) => {
    const clear: unknown = JSON.parse(row.clear);

    return { eventID: row.event_id, subjectID: row.subject_id, clear };
  });
}

// The threads feature reads what a wait holds.
function pickWaitClear(clear: unknown) {
  const wait = parseWaitClear(WAIT_KINDS.set, clear);

  invariant(wait.kind === WAIT_KINDS.set, 'a set wait reads as one');

  return wait.clear;
}

function pickAfterMs(clear: unknown): number {
  const armed = parseRepeatClear(REPEAT_ARMED_KIND, clear);

  invariant(armed.kind === REPEAT_ARMED_KIND, 'an armed repeat reads as one');

  return armed.clear.afterMs;
}

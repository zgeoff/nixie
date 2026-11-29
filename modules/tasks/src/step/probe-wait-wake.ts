import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { probeOpenWait } from '../task/wait/probe-open-wait';
import { readOpeningWaitState } from '../task/wait/read-opening-wait-state';
import type { TasksTables } from '../types';
import { hasWaitWake } from './has-wait-wake';

export interface WaitWakeQuery {
  readonly taskID: string;

  // the proposals that the step lists as waits, each once
  readonly proposalIDs: readonly string[];

  readonly stepKey: string;

  // the records that the step read
  readonly acknowledged: readonly number[];
}

// A wait can close while its task runs, by a record that lands in no inbox of the task, so the step
// that then commits `wait` is the only one left to wake it.
export async function probeWaitWake(db: Kysely<unknown>, query: WaitWakeQuery): Promise<boolean> {
  const listed = await Promise.all(
    query.proposalIDs.map((proposalID) =>
      readOpeningWaitState(db, { taskID: query.taskID, proposalID }),
    ),
  );

  const tasks = db.$extendTables<TasksTables>();

  const start = await tasks
    .selectFrom('records')
    .select('sequence')
    .where('thread', '=', query.taskID)
    .where('kind', '=', 'task.step_started')
    .where(sql`json_extract(payload, '$.stepKey')`, '=', query.stepKey)
    .executeTakeFirst();

  const closed =
    start === undefined
      ? []
      : await tasks
          .selectFrom('task_waits')
          .select(['wait_state', 'woke_sequence'])
          .where('task_id', '=', query.taskID)
          .where('woke_sequence', '>', start.sequence)
          .execute();

  const read = new Set(query.acknowledged);

  return hasWaitWake({
    listed,
    closedSince: closed
      .filter((wait) => wait.woke_sequence !== null && !read.has(wait.woke_sequence))
      .map((wait) => ({ state: wait.wait_state === 'answered' ? 'answered' : 'released' })),
    hasOpenWait: await probeOpenWait(db, query.taskID),
  });
}

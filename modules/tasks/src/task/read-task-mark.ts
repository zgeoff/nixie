import { parseJSONObject } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import type { TasksTables } from '../types';
import { taskCreatedCodec } from './codec/task-created-codec';
import { taskMarkSetCodec } from './codec/task-mark-set-codec';

export interface TaskMark {
  readonly disposable: boolean;
}

// The mark of a started task: its creation record's, then the newest change of the owner's. A task
// that no start made has no mark, and a creation record with no mark reads as kept. The caller
// passes its write transaction when it acts on the answer.
export async function readTaskMark(db: Kysely<unknown>, taskID: string): Promise<TaskMark | null> {
  const marks = await readTaskMarks(db, [taskID]);

  return marks.get(taskID) ?? null;
}

export async function readTaskMarks(
  db: Kysely<unknown>,
  taskIDs: readonly string[],
): Promise<ReadonlyMap<string, TaskMark>> {
  if (taskIDs.length === 0) {
    return new Map();
  }

  const tasks = await db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .innerJoin('records', 'records.sequence', 'tasks.created_sequence')
    .select(['tasks.task_id', 'records.payload'])
    .select((eb) =>
      eb
        .selectFrom('records as changes')
        .select('changes.payload')
        .whereRef('changes.thread', '=', 'tasks.task_id')
        .where('changes.kind', '=', 'task.mark_set')
        .orderBy('changes.sequence', 'desc')
        .limit(1)
        .as('latest_mark'),
    )
    .where('tasks.task_id', 'in', taskIDs)
    .where('tasks.started_by', 'is not', null)
    .execute();

  return new Map(
    tasks.map((task) => {
      const disposable =
        task.latest_mark === null
          ? (taskCreatedCodec.decode(parseJSONObject(task.payload)).disposable ?? false)
          : taskMarkSetCodec.decode(parseJSONObject(task.latest_mark)).disposable;

      return [task.task_id, { disposable }];
    }),
  );
}

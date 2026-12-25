import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { ChangedField } from '../definition/types.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import { WORK_SCHEMAS } from '../state/work-schemas.ts';

export interface PendingChange {
  // The event that holds the words it changes to.
  readonly eventID: string;
  readonly fields: readonly ChangedField[];
  readonly definition: TaskDefinition;
  readonly cause: readonly SubjectRef[];
  readonly askedBy: string;

  // The change that it takes back, or null.
  readonly undoes: string | null;
}

// The change of a task that waits for the user's yes, or null.
export async function readPendingChange(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<PendingChange | null> {
  const row = await tx.db
    .selectFrom('tasks_pending')
    .selectAll()
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  return row === undefined
    ? null
    : {
        eventID: row.event_id,
        fields: WORK_SCHEMAS.changeWaits.shape.fields.parse(JSON.parse(row.fields)),
        definition: parseDefinition(row.definition),
        cause: WORK_SCHEMAS.changeWaits.shape.cause.parse(JSON.parse(row.cause)),
        askedBy: row.actor_id,
        undoes: row.undoes,
      };
}

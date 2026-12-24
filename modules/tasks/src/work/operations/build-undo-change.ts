import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskChangeRow, TasksScope } from '../../types.ts';
import { pickUndoState } from '../changes/pick-undo-state.ts';
import { readLatestChangeID } from '../changes/read-latest-change-id.ts';
import { writeChangeUndone } from '../changes/write-change-undone.ts';
import { offeredRules } from '../grant/write-rules-offered.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { notFoundRefusal, versionForgottenRefusal } from './change-refusal.ts';
import { nameTakenRefusal, waitRefusal } from './create-refusal.ts';

const undoChangeInput = z.strictObject({
  changeID: z.string().min(1).describe('The change, as tasks.notices gives it.'),
});

const undoChangeOutput = z.object({
  taskID: field.id('tasks.task'),
  rules: offeredRules.nullable(),
});

const undoChangeRefusal = z.discriminatedUnion('kind', [
  notFoundRefusal,
  versionForgottenRefusal,
  nameTakenRefusal,
  waitRefusal,
  z.object({ kind: z.literal('changed-since') }),
]);

type UndoChangeRefusal = z.infer<typeof undoChangeRefusal>;

// Takes back the latest change of a task: stops a new one, puts back what a change replaced, or brings a
// stopped one back.
export function buildUndoChange(
  parts: TaskParts,
): Operation<
  TasksScope,
  z.infer<typeof undoChangeInput>,
  z.infer<typeof undoChangeOutput>,
  UndoChangeRefusal
> {
  return {
    description:
      'Takes back the latest change that was made for you to a task that starts by itself.',
    input: undoChangeInput,
    output: undoChangeOutput,
    refusal: undoChangeRefusal,
    describeRefusal: describeUndoRefusal,
    impact: () => CHANGES_TASKS,
    describe: () => ({ sentence: 'Undo a change to a task', fields: [] }),
    apply: async (tx, input) => {
      const found = await readUndoable(tx, input.changeID);

      if (found.kind !== 'found') {
        return refuse(found);
      }

      const undone = await writeChangeUndone(tx, parts, found.task, found.change);

      return undone.kind === 'undone'
        ? done({
            taskID: toSubjectID(found.task.task_id, TASK_SUBJECT_TYPE),
            rules: undone.rules,
          })
        : refuse(undone);
    },
  };
}

function describeUndoRefusal(refusal: UndoChangeRefusal): string {
  return match(refusal)
    .with({ kind: 'not-found' }, () => 'There is no such change to a task.')
    .with({ kind: 'version-forgotten' }, () => 'What the task was before is gone.')
    .with(
      { kind: 'name-taken' },
      () => 'Another task has that name now, so this one stays stopped.',
    )
    .with({ kind: 'wait-refused' }, (refused) => refused.sentence)
    .with({ kind: 'changed-since' }, () => 'The task has changed since.')
    .exhaustive();
}

type Undoable =
  | { readonly kind: 'found'; readonly task: TaskItem; readonly change: TaskChangeRow }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'changed-since' };

async function readUndoable(tx: ApplyTx<TasksScope, never>, changeID: string): Promise<Undoable> {
  const change = await tx.db
    .selectFrom('tasks_changes')
    .selectAll()
    .where('change_id', '=', changeID)
    .where('is_on_trigger', '=', 1)
    .executeTakeFirst();

  const task = change === undefined ? null : await readTask(tx, change.task_id);

  if (change === undefined || task === null) {
    return { kind: 'not-found' };
  }

  const latestID = await readLatestChangeID(tx, task.task_id);

  return pickUndoState(change, latestID, task.state) === 'available'
    ? { kind: 'found', task, change }
    : { kind: 'changed-since' };
}

import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';

// Gives each run of a one-off whose model is gone the model that its task has now, once, and lets it go
// on. It could otherwise wait for ever and block each later start. Nothing else that was changed since
// the run opened reaches it.
export async function writeModelsTaken(tx: WriteTx<TasksScope>, parts: TaskParts): Promise<void> {
  const models = await parts.options.listModels(tx.wired);

  const names = new Set(models.map((model) => model.name));

  const runs = await tx.db
    .selectFrom('tasks_runs')
    .select(['run_id', 'task_id', 'thread_id', 'definition'])
    .where('state', '=', 'open')
    .execute();

  for (const run of runs) {
    const opened = parseDefinition(run.definition).model;
    const task = opened === null || names.has(opened) ? null : await readTask(tx, run.task_id);

    if (task === null || task.is_ongoing === 1) {
      continue;
    }

    const model = task.definition.model;

    if (model !== null && !names.has(model)) {
      continue;
    }

    await tx.append({
      kind: TASK_KINDS.modelTaken,
      subject: { type: RUN_SUBJECT_TYPE, id: run.run_id },
      clear: { model },
    });

    await parts.work.lookAgain(tx.wired, run.thread_id);
  }
}

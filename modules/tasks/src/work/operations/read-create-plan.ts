import type { InvalidInput, ReadTx, SubjectRef } from '@heynixie/kernel';
import { invalid } from '@heynixie/kernel';
import type { z } from 'zod';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { pickStartLimits } from '../../limits/pick-start-limits.ts';
import { refuseUnknownTools } from '../../operations/refuse-unknown-tools.ts';
import type { unknownToolsRefusal } from '../../operations/refuse-unknown-tools.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import { findEventText } from '../../state/find-event-text.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { parseActions } from '../choice/parse-actions.ts';
import { pickTaskChoice } from '../choice/pick-task-choice.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import type { CreateTaskInput } from '../inputs/create-task-input.ts';
import { readTaskTools } from '../read-task-tools.ts';
import type { TaskAction, TaskParts } from '../types.ts';
import type { nameTakenRefusal, overLimitRefusal } from './create-refusal.ts';

type CreateRefusal =
  | z.infer<typeof unknownToolsRefusal>
  | z.infer<typeof nameTakenRefusal>
  | z.infer<typeof overLimitRefusal>;

export type CreatePlan =
  | { readonly kind: 'new'; readonly actions: readonly TaskAction[] | null }

  // The task that already has the name and the brief.
  | { readonly kind: 'repeat'; readonly task: TaskItemRow }
  | { readonly kind: 'refused'; readonly refusal: CreateRefusal }
  | InvalidInput;

// Stands in for the ID of a task that isn't there yet.
const NEW_KEY = 'new';

// What a create would do now, or why it can't. The check and the apply both ask, because time passes
// while a card waits.
export async function readCreatePlan(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  input: CreateTaskInput,
  cause: readonly SubjectRef[],
): Promise<CreatePlan> {
  const tools = readTaskTools(parts);
  const waitsFor = input.when?.on ?? null;
  const choice = pickTaskChoice(input.actions, { tools, waitsFor });

  if (choice.kind === 'unknown') {
    const available = tools.map((tool) => tool.name);

    return { kind: 'refused', refusal: refuseUnknownTools(choice.unknown, available).refusal };
  }

  const named = await readNamedTask(tx, input.name);

  if (named !== null && named.brief !== input.brief) {
    return { kind: 'refused', refusal: buildNameTaken(named.task.task_id) };
  }

  const settings = await readLimitSettings(tx);

  const limits = pickStartLimits(input.limits, { ...settings, isPriced: true });

  if (limits.kind === 'over-limit') {
    return { kind: 'refused', refusal: limits };
  }

  // A repeat changes only what the task waits for, so its wait goes with the tools it already has.
  const actions =
    named === null
      ? (choice.actions?.map((action) => action.name) ?? null)
      : parseActions(named.task.actions);

  const refused =
    input.when === undefined
      ? null
      : await parts.waits.check(tx.wired, {
          key: named?.task.task_id ?? NEW_KEY,
          when: input.when,
          cause,
          ...pickWaitOperations(actions, input.when.on),
        });

  if (refused !== null) {
    return invalid(['when', refused.path], refused.reason);
  }

  return named === null
    ? { kind: 'new', actions: choice.actions }
    : { kind: 'repeat', task: named.task };
}

interface NamedTask {
  readonly task: TaskItemRow;
  readonly brief: string | null;
}

// The task that has not ended and has exactly this name, or null.
async function readNamedTask(tx: ReadTx<TasksScope>, name: string): Promise<NamedTask | null> {
  const open = await tx.db
    .selectFrom('tasks_tasks')
    .selectAll()
    .where('state', '=', 'open')
    .orderBy('created_at_ms')
    .execute();

  const payloads = await tx.readPayloads(open.map((task) => task.created_event_id));

  const task = open.find(
    (one) => findEventText(payloads.get(one.created_event_id), 'name') === name,
  );

  return task === undefined
    ? null
    : { task, brief: findEventText(payloads.get(task.created_event_id), 'brief') };
}

// A refusal outlives a forget of the task it names, so it never holds the task's name.
function buildNameTaken(taskID: string): z.infer<typeof nameTakenRefusal> {
  return {
    kind: 'name-taken',
    taskID: toSubjectID(taskID, TASK_SUBJECT_TYPE),
    sentence:
      'A task that has not ended has this name, with another brief. Message that task, or pick another name.',
  };
}

import { invalid } from '@heynixie/kernel';
import type { ActionOrigin, Effect, InvalidInput, ReadTx } from '@heynixie/kernel';
import type { When } from '@heynixie/threads';
import type { z } from 'zod';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import { buildCreatedDefinition } from '../definition/build-created-definition.ts';
import { collectChangedFields } from '../definition/collect-changed-fields.ts';
import { pickNextDefinition } from '../definition/pick-next-definition.ts';
import { pickSettingEffects } from '../definition/pick-setting-effects.ts';
import { readSettingFacts } from '../definition/read-setting-facts.ts';
import type { CreateTaskInput } from '../inputs/create-task-input.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';
import { readNamedTask } from '../state/read-named-task.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import type { createRefusal, nameTakenRefusal } from './create-refusal.ts';
import { pickRepeatSentence } from './pick-repeat-sentence.ts';

export type CreatePlan =
  | {
      readonly kind: 'new';
      readonly definition: TaskDefinition;

      // What the create does beside making a task, which always asks.
      readonly effects: readonly Effect[];
    }

  // The task that already has the name and the brief, and what the create asks of it in vain.
  | {
      readonly kind: 'repeat';
      readonly task: TaskItem;
      readonly words: DefinitionWords;
      readonly sentence: string | null;
    }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof createRefusal> }
  | InvalidInput;

// Stands in for the ID of a task that isn't there yet.
const NEW_KEY = 'new';

// What a create would do now, or why it can't. The check and the apply both ask, because time passes
// while a card waits.
export async function readCreatePlan(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  input: CreateTaskInput,
  action: Pick<ActionOrigin, 'actor' | 'cause' | 'onlyUses'>,
): Promise<CreatePlan> {
  const facts = await readSettingFacts(tx, parts, action, input);

  const asked = { ...input, startsOn: input.when?.on ?? null };
  const fresh = pickNextDefinition(buildCreatedDefinition(asked, facts), input, facts);

  if (fresh.kind === 'refused') {
    return fresh;
  }

  const named = await readNamedTask(tx, input.name);

  if (named !== null && named.words.brief !== input.brief) {
    return { kind: 'refused', refusal: buildNameTaken(named.task.task_id) };
  }

  // A repeat changes only what the task waits for, so its wait goes with the tools it already has.
  const definition = named?.task.definition ?? fresh.definition;

  if (input.when !== undefined) {
    const refused = await readWaitIssue(tx, parts, action, {
      key: named?.task.task_id ?? NEW_KEY,
      when: input.when,
      definition,
    });

    if (refused !== null) {
      return refused;
    }
  }

  if (named === null) {
    return {
      kind: 'new',
      definition: fresh.definition,
      effects: pickSettingEffects(null, fresh.definition, facts.models),
    };
  }

  const again = pickNextDefinition(definition, input, facts);
  const changed = again.kind === 'next' ? collectChangedFields(definition, again.definition) : [];

  const sentence = pickRepeatSentence(
    changed,
    input.ongoing !== undefined && input.ongoing !== (named.task.is_ongoing === 1),
  );

  if (input.when === undefined) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'already-open',
        taskID: toSubjectID(named.task.task_id, TASK_SUBJECT_TYPE),
        sentence: sentence ?? 'This task was already there, and it goes on as it was.',
      },
    };
  }

  return { kind: 'repeat', task: named.task, words: named.words, sentence };
}

// A refusal outlives a forget of the task it names, so it never holds the task's name.
function buildNameTaken(taskID: string): z.infer<typeof nameTakenRefusal> {
  return {
    kind: 'name-taken',
    taskID: toSubjectID(taskID, TASK_SUBJECT_TYPE),
    sentence:
      'A task that has not ended has this name, with another brief. Change that task with tasks_change, message it, or pick another name.',
  };
}

interface AskedWait {
  readonly key: string;
  readonly when: When;
  readonly definition: TaskDefinition;
}

async function readWaitIssue(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  action: Pick<ActionOrigin, 'cause'>,
  asked: AskedWait,
): Promise<InvalidInput | null> {
  const refused = await parts.waits.check(tx.wired, {
    key: asked.key,
    when: asked.when,
    cause: action.cause,
    ...pickWaitOperations(pickActionNames(asked.definition), parts.options.listTriggers()),
  });

  return refused === null ? null : invalid(['when', refused.path], refused.reason);
}

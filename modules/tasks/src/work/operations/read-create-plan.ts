import { invalid } from '@heynixie/kernel';
import type { ActionOrigin, Effect, InvalidInput, ReadTx } from '@heynixie/kernel';
import type { When } from '@heynixie/threads';
import type { z } from 'zod';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickWaitIssue } from '../choice/pick-wait-issue.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import { readTriggerNames } from '../choice/read-trigger-names.ts';
import { buildCreatedDefinition } from '../definition/build-created-definition.ts';
import { collectChangedFields } from '../definition/collect-changed-fields.ts';
import { parseAskedPlaces } from '../definition/parse-asked-places.ts';
import { pickNextDefinition } from '../definition/pick-next-definition.ts';
import { pickSettingEffects } from '../definition/pick-setting-effects.ts';
import { readSettingFacts } from '../definition/read-setting-facts.ts';
import type { SettingFacts } from '../definition/types.ts';
import type { CreateTaskInput } from '../inputs/create-task-input.ts';
import { collectUncoveredPlaces } from '../started/collect-uncovered-places.ts';
import { pickStartedAsked } from '../started/pick-started-asked.ts';
import { pickThreadHolds } from '../started/pick-thread-holds.ts';
import { readStarter } from '../started/read-starter.ts';
import type { Starter } from '../started/read-starter.ts';
import { readWithheld } from '../started/read-withheld.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';
import { readNamedTask } from '../state/read-named-task.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import type { TaskItem, TaskParts, WholeTask } from '../types.ts';
import type { createRefusal, nameTakenRefusal } from './create-refusal.ts';
import { pickRepeatSentence } from './pick-repeat-sentence.ts';

export type CreatePlan =
  | {
      readonly kind: 'new';
      readonly definition: WholeDefinition;

      // The task that starts it, or null for you and the conversation.
      readonly starter: TaskItem | null;

      // What the create does beside making a task, which always asks.
      readonly effects: readonly Effect[];
    }

  // The task that already has the name and the brief, and what the create asks of it in vain.
  | {
      readonly kind: 'repeat';
      readonly task: WholeTask;
      readonly words: DefinitionWords;
      readonly sentence: string | null;

      // Whether it gives the task another time or trigger, which is a change of the task.
      readonly isWhenChanged: boolean;

      // What it would do under another name, which you can give it on its card.
      readonly effects: readonly Effect[];
    }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof createRefusal> }
  | InvalidInput;

interface CreateAction extends Pick<ActionOrigin, 'actor' | 'cause' | 'onlyUses'> {
  // When the create was asked, which a card can put well before it runs.
  readonly askedAtMs: number;
  readonly onFresh?: (definition: WholeDefinition | null) => void;
}

// Stands in for the ID of a task that isn't there yet.
const NEW_KEY = 'new';

// What a create would do now, or why it can't. The check and the apply both ask, because time passes
// while a card waits.
export async function readCreatePlan(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  input: CreateTaskInput,
  action: CreateAction,
): Promise<CreatePlan> {
  const starter = await readStarter(tx, parts, action.cause);

  if (starter !== null && input.when !== undefined) {
    return { kind: 'refused', refusal: { kind: 'starts-now-only' } };
  }

  const facts = await readSettingFacts(tx, parts, action, input);

  // What a task holds is read from its definition, with its places and its skills.
  const withheld = starter === null ? await readWithheld(tx, parts, action.cause) : [];

  const fresh = pickFresh(parts, input, {
    facts,
    starter,
    withheld,
    askedAtMs: action.askedAtMs,
  });

  const proposed = fresh.kind === 'next' ? fresh.definition : null;

  action.onFresh?.(proposed);

  if (fresh.kind !== 'next') {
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

  const effects = pickSettingEffects(null, fresh.definition);

  if (named === null) {
    return {
      kind: 'new',
      definition: fresh.definition,
      starter: starter?.task ?? null,
      effects,
    };
  }

  const changed = collectChangedFields(
    definition,
    pickAskedAgain(definition, input, fresh.definition),
  );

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

  const when = { on: input.when.on, match: input.when.match };

  return {
    kind: 'repeat',
    task: named.task,
    words: named.words,
    sentence,
    isWhenChanged: JSON.stringify(named.words.when) !== JSON.stringify(when),
    effects,
  };
}

type Fresh =
  | { readonly kind: 'next'; readonly definition: WholeDefinition }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof createRefusal> }
  | InvalidInput;

interface FreshFacts {
  readonly facts: SettingFacts;
  readonly starter: Starter | null;

  // What the thread that starts it was not given, when no task does.
  readonly withheld: readonly string[];
  readonly askedAtMs: number;
}

// What a new task would have, with what its starter lacks refused or left out.
function pickFresh(
  parts: Pick<TaskParts, 'options'>,
  input: CreateTaskInput,
  known: FreshFacts,
): Fresh {
  const facts = {
    ...known.facts,
    accounts: known.facts.accounts.filter((account) => account.connectedAtMs <= known.askedAtMs),
  };

  const starter = known.starter;
  const places = parseAskedPlaces(parts, input.places);

  if (places.kind === 'invalid') {
    return places;
  }

  const asked = { ...input, places: places.places, startsOn: input.when?.on ?? null };
  const base = buildCreatedDefinition(asked, facts, known.askedAtMs);

  const holds =
    starter?.holds ??
    pickThreadHolds(
      known.withheld,
      { accounts: base.accounts, places: asked.places ?? [], skills: asked.skills ?? [] },
      facts,
    );

  if (holds === null) {
    return pickNextDefinition(base, asked, facts);
  }

  const given = pickStartedAsked({ asked, facts }, holds, (more, had) =>
    collectUncoveredPlaces(parts, more, had),
  );

  if (given.kind === 'refused') {
    return given;
  }

  const held = new Set(holds.accounts.map((account) => account.id));

  const accounts = base.accounts.filter((account) => held.has(account.id));

  return pickNextDefinition({ ...base, accounts }, given.asked, facts);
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
  readonly definition: WholeDefinition;
}

async function readWaitIssue(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  action: Pick<ActionOrigin, 'cause'>,
  asked: AskedWait,
): Promise<InvalidInput | null> {
  const names = pickActionNames(asked.definition);
  const triggers = readTriggerNames(parts);
  const time = parts.options.time;
  const issue = pickWaitIssue(names, asked.when.on, { triggers, time });

  // A repeat gives the task no actions, so there the wait's own reason stands.
  if (issue !== null && asked.key === NEW_KEY) {
    return invalid(['actions'], issue);
  }

  const refused = await parts.waits.check(tx.wired, {
    key: asked.key,
    when: asked.when,
    cause: action.cause,
    ...pickWaitOperations(names, triggers, time),
  });

  return refused === null ? null : invalid(['when', refused.path], refused.reason);
}

// The task as it would be if this create changed it: each part that the call names, and the rest as it is.
function pickAskedAgain(
  definition: WholeDefinition,
  input: CreateTaskInput,
  fresh: WholeDefinition,
): WholeDefinition {
  return {
    ...definition,
    ...(input.actions === undefined ? {} : { actions: fresh.actions }),
    ...(input.places === undefined ? {} : { places: fresh.places }),
    ...(input.report === undefined ? {} : { report: fresh.report }),
    ...(input.model === undefined ? {} : { model: fresh.model }),
    ...(input.skills === undefined ? {} : { skills: fresh.skills }),
    ...(input.accounts === undefined ? {} : { accounts: fresh.accounts }),
    ...(input.ownNotes === undefined ? {} : { ownNotes: fresh.ownNotes }),
    context: {
      persona: input.context?.persona ?? definition.context.persona,
      memory: input.context?.memory ?? definition.context.memory,
    },
  };
}

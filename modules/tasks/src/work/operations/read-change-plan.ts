import { invalid } from '@heynixie/kernel';
import type { ActionOrigin, Effect, InvalidInput, ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickWaitIssue } from '../choice/pick-wait-issue.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import { collectChangedFields } from '../definition/collect-changed-fields.ts';
import { parseAskedPlaces } from '../definition/parse-asked-places.ts';
import { pickNextDefinition } from '../definition/pick-next-definition.ts';
import { pickSettingEffects } from '../definition/pick-setting-effects.ts';
import { readNamingRefusal } from '../definition/read-naming-refusal.ts';
import { readSettingFacts } from '../definition/read-setting-facts.ts';
import type { ChangedField } from '../definition/types.ts';
import type { ChangeTaskInput } from '../inputs/change-task-input.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskAccount, TaskItem, TaskParts } from '../types.ts';
import type { changeRefusal } from './change-refusal.ts';

export interface PlannedChange {
  readonly kind: 'change';
  readonly task: TaskItem;
  readonly before: DefinitionWords;
  readonly words: DefinitionWords;
  readonly definition: TaskDefinition;
  readonly fields: readonly ChangedField[];

  // Whether the wait must be set again: for another trigger or time, one that broke, or because what
  // the task may hear or use changed.
  readonly isWaitSet: boolean;
  readonly isBriefNew: boolean;
  readonly effects: readonly Effect[];
  readonly accounts: readonly TaskAccount[];
}

export type ChangePlan =
  | PlannedChange
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof changeRefusal> }
  | InvalidInput;

// What a change would do now, or why it can't. The check, the impact, the card and the apply all ask.
export async function readChangePlan(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  input: ChangeTaskInput,
  action: Pick<ActionOrigin, 'actor' | 'cause' | 'onlyUses'> | null,
): Promise<ChangePlan> {
  const task = await readTask(tx, input.taskID);

  if (task === null) {
    return { kind: 'refused', refusal: { kind: 'not-found' } };
  }

  if (task.state !== 'open') {
    return { kind: 'refused', refusal: { kind: 'ended', state: task.state } };
  }

  const before = await readEventWords(tx, task.definition_event_id, parseDefinitionWords);

  if (before === null) {
    return { kind: 'refused', refusal: { kind: 'version-forgotten' } };
  }

  const facts = await readSettingFacts(tx, parts, action, input);

  const when = input.when === undefined ? before.when : input.when;
  const places = parseAskedPlaces(parts, input.places);

  if (places.kind === 'invalid') {
    return places;
  }

  const next = pickNextDefinition(
    task.definition,
    {
      ...input,
      places: places.places,
      ...(input.when === undefined ? {} : { startsOn: input.when?.on ?? null }),
    },
    facts,
  );

  if (next.kind === 'refused') {
    return next;
  }

  const words = { name: before.name, brief: input.brief ?? before.brief, when };
  const isWhenChanged = JSON.stringify(before.when) !== JSON.stringify(when);
  const settings = collectChangedFields(task.definition, next.definition);

  const fields: ChangedField[] = [
    ...(before.brief === words.brief ? [] : ['brief' as const]),
    ...(isWhenChanged ? ['when' as const] : []),
    ...settings,
  ];

  const isLater = task.is_ongoing === 1 || next.definition.startsOn !== null;
  const wasLater = task.is_ongoing === 1 || task.definition.startsOn !== null;

  // Only a change of what it uses or reaches has to name it, so a task that came over as it was keeps
  // going on.
  const unnamed =
    settings.some((one) => one === 'actions' || one === 'places') || isLater !== wasLater
      ? await readNamingRefusal(tx, parts, {
          definition: next.definition,
          isOngoing: task.is_ongoing === 1,
          tools: facts.tools,
        })
      : null;

  if (unnamed !== null) {
    return { kind: 'refused', refusal: unnamed };
  }

  // The same trigger again sets a wait that broke.
  const isMended = input.when !== undefined && when !== null && task.wait_break !== null;

  if (fields.length === 0 && !isMended) {
    return { kind: 'refused', refusal: { kind: 'nothing-to-change' } };
  }

  if (when === null && isWhenChanged && task.thread_id === null) {
    const runs = await readOpenRuns(tx, task.task_id);

    if (runs.length === 0) {
      return { kind: 'refused', refusal: { kind: 'would-never-start' } };
    }
  }

  // A single time that has come leaves no wait.
  const wait = await parts.waits.read(tx.wired, task.task_id);

  const isWaiting = isWhenChanged || isMended ? when !== null : wait !== null;

  // A run whose model is gone takes the new one at once.
  const open = await readOpenRuns(tx, task.task_id);

  const names = new Set(facts.models.map((one) => one.name));

  const isModelGone = open
    .map((run) => parseDefinition(run.definition).model)
    .some((model) => model !== null && !names.has(model));

  const isForNextStart = fields.some(
    (one) => one !== 'when' && one !== 'report' && !(one === 'model' && isModelGone),
  );

  if (task.is_ongoing === 0 && !isWaiting && isForNextStart && task.wait_break === null) {
    return { kind: 'refused', refusal: { kind: 'no-next-start' } };
  }

  const isHeardAnew =
    wait !== null && settings.some((one) => one === 'actions' || one === 'accounts');

  const isWaitSet = when !== null && (isWhenChanged || isMended || isHeardAnew);

  if (isWaitSet) {
    const issue = pickWaitIssue(pickActionNames(next.definition), when.on, facts.triggers);

    if (issue !== null) {
      return invalid(['actions'], issue);
    }

    const refused = await parts.waits.check(tx.wired, {
      key: task.task_id,
      when,
      cause: action?.cause ?? [],
      ...pickWaitOperations(pickActionNames(next.definition), facts.triggers),
    });

    if (refused !== null) {
      return invalid(['when', refused.path], refused.reason);
    }
  }

  return {
    kind: 'change',
    task,
    before,
    words,
    definition: next.definition,
    fields,
    isWaitSet,
    isBriefNew: before.brief !== words.brief,
    effects: pickSettingEffects(task.definition, next.definition, facts.models),
    accounts: facts.accounts,
  };
}

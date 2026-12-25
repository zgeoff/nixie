import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, DescriptionField, Operation, ReadTx, WriteTx } from '@heynixie/kernel';
import type { When } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickGivenTools } from '../choice/pick-given-tools.ts';
import { GUARDED_MODEL_EFFECT, OWN_NOTES_EFFECT, TASK_KINDS } from '../constants.ts';
import { buildCreatedDefinition } from '../definition/build-created-definition.ts';
import { collectChangedFields } from '../definition/collect-changed-fields.ts';
import { SETTING_LABELS } from '../definition/constants.ts';
import { describeSettingRefusal } from '../definition/describe-setting-refusal.ts';
import { formatSetting } from '../definition/format-setting.ts';
import type { SettingField } from '../definition/format-setting.ts';
import { parseAskedPlaces } from '../definition/parse-asked-places.ts';
import { pickNextDefinition } from '../definition/pick-next-definition.ts';
import { readSettingFacts } from '../definition/read-setting-facts.ts';
import { isUserAsking } from '../grant/is-user-asking.ts';
import { readAncestorIDs } from '../grant/read-ancestor-ids.ts';
import { offeredRules } from '../grant/to-offered-rules.ts';
import type { OfferedRules } from '../grant/to-offered-rules.ts';
import { writeChange } from '../grant/write-change.ts';
import { writeFirstCard } from '../grant/write-first-card.ts';
import { createTaskInput } from '../inputs/create-task-input.ts';
import type { CreateTaskInput } from '../inputs/create-task-input.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { writeFirstThread } from '../runs/write-first-thread.ts';
import { readNamedTask } from '../state/read-named-task.ts';
import { readTask } from '../state/read-task.ts';
import { readWhenText } from '../triggers/read-when-text.ts';
import { writeTaskWait } from '../triggers/write-task-wait.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { createRefusal } from './create-refusal.ts';
import { readCreatePlan } from './read-create-plan.ts';
import type { CreatePlan } from './read-create-plan.ts';

const createTaskOutput = z.object({
  kind: z.literal('created'),
  taskID: field.id('tasks.task'),
  isRepeat: z.boolean(),
  sentence: z.string().optional(),
  tools: z.array(z.string()),
  firstAtMs: field.time().nullable(),
  rules: offeredRules.nullable(),
});

type CreateTaskOutput = z.infer<typeof createTaskOutput>;

const DESCRIPTION = [
  'Creates a task that works on its own from your brief, and returns its taskID.',
  'Its report reaches you as a message after this turn.',
  'Use it for work that needs its own context or can run in the background, such as research, and for work that repeats, such as a weekly summary.',
  'When an open task may already cover the work, check tasks_list and send the work to it with tasks_message.',
  'For a task with a when or an ongoing one, name its tools in actions, so that {{ owner.name }} can answer for all of them once.',
  "When the result lists rule changes, nixie shows {{ owner.name }} one card for all of them, so don't ask for them yourself.",
  'To change a task that has not ended, use tasks_change.',
].join(' ');

export function buildCreateTask(
  parts: TaskParts,
): Operation<TasksScope, CreateTaskInput, CreateTaskOutput, z.infer<typeof createRefusal>> {
  return {
    description: DESCRIPTION,
    toolName: 'tasks_create',
    input: createTaskInput,
    content: ['name', 'brief'],
    output: createTaskOutput,
    refusal: createRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with(
          { kind: 'already-open' },
          () => 'This task was already there, so nothing was created.',
        )
        .with(
          { kind: 'wider-than-starter' },
          (one) =>
            `A task gives another only what it has itself, and it has no ${[...one.actions, ...one.places, ...one.skills, ...one.accounts].join(', ')}.`,
        )
        .with(
          { kind: 'starts-now-only' },
          () =>
            'A task starts another one now, so leave when out. Only the conversation sets a schedule.',
        )
        .with({ kind: 'name-taken' }, { kind: 'wait-refused' }, (one) => one.sentence)
        .otherwise((one) => describeSettingRefusal(one)),
    effects: ['tasks.create', GUARDED_MODEL_EFFECT, OWN_NOTES_EFFECT],

    // Looking for the name opens every open task, and the result holds nothing of the others.
    sources: (output, touched) =>
      touched.filter(
        (subject) => subject.type !== TASK_SUBJECT_TYPE || subject.id === output.taskID,
      ),
    check: async (input, tx) => {
      const plan = await readCreatePlan(tx, parts, input, tx.action);

      return plan.kind === 'refused' || plan.kind === 'invalid' ? plan : undefined;
    },
    impact: async (input, tx) => {
      const plan = await readCreatePlan(tx, parts, input, tx.action);

      return {
        ...CHANGES_TASKS,
        effects: ['tasks.create', ...(plan.kind === 'new' ? plan.effects : [])],
      };
    },
    describe: async (input, tx) => ({
      sentence: input.ongoing === true ? 'Create an ongoing task' : 'Create a task',
      fields: await readCardFields(tx, parts, input),
    }),
    expiresAtMs: (input) =>
      input.when === undefined ? null : parts.waits.pickTooLateAtMs(input.when),
    apply: async (tx, input) => {
      const plan = await readCreatePlan(tx, parts, input, tx.action);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      if (plan.kind === 'invalid') {
        return refuse({ kind: 'wait-refused', sentence: plan.message } as const);
      }

      const written = await writePlanned(tx, parts, input, plan);

      // Nothing is kept of a task that could not wait.
      if (written.kind === 'refused') {
        return refuse({ kind: 'wait-refused', sentence: written.sentence } as const);
      }

      const task = written.task;

      const wait = await parts.waits.read(tx.wired, task.task_id);

      const tools = pickGivenTools(readTaskTools(parts), pickActionNames(task.definition));
      const sentence = plan.kind === 'new' ? null : plan.sentence;

      return done({
        kind: 'created',
        taskID: toSubjectID(task.task_id, TASK_SUBJECT_TYPE),
        isRepeat: plan.kind === 'repeat',
        ...(sentence === null ? {} : { sentence }),
        tools: tools.map((tool) => tool.name),
        firstAtMs: wait?.nextAtMs ?? null,

        rules: written.rules,
      } as const);
    },
  };
}

// A create that repeats a task leaves it what it was given, so the card shows that. Only one with a when
// can repeat a task, so any other opens none, and a forget of one leaves its card.
async function readCardFields(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  input: CreateTaskInput,
): Promise<DescriptionField[]> {
  const named = input.when === undefined ? null : await readNamedTask(tx, input.name);

  const facts = await readSettingFacts(tx, parts, null, input);

  const base = buildCreatedDefinition({ startsOn: input.when?.on ?? null }, facts);
  const places = parseAskedPlaces(parts, input.places);

  const picked = pickNextDefinition(
    base,
    { ...input, places: places.kind === 'parsed' ? places.places : [] },
    facts,
  );

  const fresh = picked.kind === 'next' ? picked.definition : base;
  const definition = named?.words.brief === input.brief ? named.task.definition : fresh;

  const given = collectChangedFields(base, definition).filter(
    (one): one is Exclude<SettingField, 'actions'> => one !== 'actions',
  );

  return [
    { label: 'Name', value: input.name, edit: { path: ['name'], kind: 'text' } },
    { label: 'Brief', value: input.brief, edit: { path: ['brief'], kind: 'text' } },
    ...(input.when === undefined
      ? []
      : [{ label: 'Starts on', value: await readWhenText(tx, parts, input.when) }]),
    ...['actions' as const, ...given].map((one) => ({
      label: SETTING_LABELS[one],
      value: formatSetting(definition, one, facts.accounts),
    })),
  ];
}

type Written =
  | { readonly kind: 'written'; readonly task: TaskItem; readonly rules: OfferedRules | null }
  | { readonly kind: 'refused'; readonly sentence: string };

// Makes the task, or gives the one that was there the new time or trigger alone.
async function writePlanned(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  input: CreateTaskInput,
  plan: Extract<CreatePlan, { readonly kind: 'new' | 'repeat' }>,
): Promise<Written> {
  const when = input.when ?? null;
  const cause = tx.action.cause;

  if (plan.kind === 'repeat') {
    const changed = await writeChange(tx, parts, {
      task: plan.task,
      words: { ...plan.words, when },
      definition: { ...plan.task.definition, startsOn: when?.on ?? null },
      fields: ['when'],
      isBriefNew: false,
      isWaitSet: when !== null,
      cause,
      isByUser: isUserAsking(parts.options, tx.action),
      undoes: null,
    });

    return changed.kind === 'refused'
      ? changed
      : { kind: 'written', task: plan.task, rules: changed.rules };
  }

  const task = await writeCreated(tx, parts, input, plan);

  const refused = when === null ? null : await writeTaskWait(tx, parts, task, { when, cause });

  if (refused !== null) {
    return { kind: 'refused', sentence: refused };
  }

  await writeFirstThread(tx, parts, task);

  // An import brings a task over with what it could do, so it waits for no card.
  const isCarried = (parts.options.readCarriedTaskID?.() ?? null) !== null;
  const rules = isCarried ? null : await writeFirstCard(tx, parts, task);

  return { kind: 'written', task, rules };
}

async function writeCreated(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  input: CreateTaskInput,
  plan: Extract<CreatePlan, { readonly kind: 'new' }>,
): Promise<TaskItem> {
  const carriedID = parts.options.readCarriedTaskID?.() ?? null;

  const subject =
    carriedID === null
      ? tx.newSubject(TASK_SUBJECT_TYPE)
      : ({ type: TASK_SUBJECT_TYPE, id: carriedID } as const);

  const startedBy =
    plan.starter === null
      ? []
      : [plan.starter.task_id, ...(await readAncestorIDs(tx, plan.starter.task_id))];

  await tx.append({
    kind: TASK_KINDS.created,
    subject,
    clear: {
      isOngoing: input.ongoing === true,
      definition: { ...plan.definition },
      startedBy: [...startedBy],
    },
    copies: [],
    payload: { name: input.name, brief: input.brief, when: toStoredWhen(input.when) },
  });

  const task = await readTask(tx, subject.id);

  invariant(task !== null, 'a task has a row once it was created');

  return task;
}

function toStoredWhen(when: When | undefined): { on: string; match: When['match'] } | null {
  return when === undefined ? null : { on: when.on, match: when.match };
}

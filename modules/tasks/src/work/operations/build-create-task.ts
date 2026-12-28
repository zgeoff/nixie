import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, Description, Operation, ReadTx, WriteTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { When } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickGivenTools } from '../choice/pick-given-tools.ts';
import { readAccounts } from '../choice/read-accounts.ts';
import { OWN_NOTES_EFFECT, TASK_KINDS } from '../constants.ts';
import { buildCreatedDefinition } from '../definition/build-created-definition.ts';
import { collectChangedFields } from '../definition/collect-changed-fields.ts';
import { SETTING_LABELS } from '../definition/constants.ts';
import { formatSetting } from '../definition/format-setting.ts';
import type { SettingField } from '../definition/format-setting.ts';
import { offeredRules } from '../grant/to-offered-rules.ts';
import type { OfferedRules } from '../grant/to-offered-rules.ts';
import { writeChange } from '../grant/write-change.ts';
import { writeOffer } from '../grant/write-offer.ts';
import { createTaskInput } from '../inputs/create-task-input.ts';
import type { CreateTaskInput } from '../inputs/create-task-input.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { writeFirstThread } from '../runs/write-first-thread.ts';
import { readNamedTask } from '../state/read-named-task.ts';
import { readTask } from '../state/read-task.ts';
import { storedDefinition } from '../state/stored-definition.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import { readWhenText } from '../triggers/read-when-text.ts';
import { writeTaskWait } from '../triggers/write-task-wait.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { createRefusal, describeCreateRefusal } from './create-refusal.ts';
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
  'The report includes the task ID and goes to whoever started the task, unless report is none. If the task that started it has ended, the report stays on its own page.',
  'Use it for work that needs its own context or can run in the background, such as research, and for work that repeats, such as a weekly summary.',
  'When an open task may already cover the work, check tasks_list and send the work to it with tasks_message.',
  "When you schedule a task, {{ owner.name }} gets a notice with Undo. When the result lists rule changes, nixie shows {{ owner.name }} one card for all of them, so don't ask for them yourself. The task goes on meanwhile.",
  'With the same name and brief as an open task, you can set its trigger again by passing when. Without when, the repeat is refused. Use tasks_change for other changes. You can reuse the name once the task ends.',
].join(' ');

export function buildCreateTask(
  parts: TaskParts,
): Operation<TasksScope, CreateTaskInput, CreateTaskOutput, z.infer<typeof createRefusal>> {
  // The card has no action context to identify the starter. The kernel checks impact on the
  // same parsed input object before drawing it, even on redraw and after an edit.
  const definitions = new WeakMap<CreateTaskInput, WholeDefinition | null>();

  return {
    description: DESCRIPTION,
    toolName: 'tasks_create',
    input: createTaskInput,
    content: ['name', 'brief'],
    output: createTaskOutput,
    refusal: createRefusal,
    describeRefusal: describeCreateRefusal,
    effects: ['tasks.create', 'tasks.change', OWN_NOTES_EFFECT],

    // Looking for the name opens every open task, and the result holds nothing of the others.
    sources: (output, touched) =>
      touched.filter(
        (subject) => subject.type !== TASK_SUBJECT_TYPE || subject.id === output.taskID,
      ),
    check: async (input, tx) => {
      const plan = await readCreatePlan(tx, parts, input, { ...tx.action, askedAtMs: tx.nowMs });

      return plan.kind === 'refused' || plan.kind === 'invalid' ? plan : undefined;
    },
    impact: async (input, tx) => {
      const plan = await readCreatePlan(tx, parts, input, {
        ...tx.action,
        askedAtMs: tx.nowMs,
        onFresh: (definition) => {
          definitions.set(input, definition);
        },
      });

      const changed = plan.kind === 'repeat' && plan.isWhenChanged ? plan.task : null;

      return {
        ...CHANGES_TASKS,
        effects: [
          'tasks.create',
          ...(changed === null ? [] : ['tasks.change' as const]),
          ...(plan.kind === 'new' || plan.kind === 'repeat' ? plan.effects : []),
        ],
        ...(changed === null ? {} : { uses: [{ type: TASK_SUBJECT_TYPE, id: changed.task_id }] }),
      };
    },
    describe: (input, tx) => readCard(tx, parts, input, definitions.get(input)),
    expiresAtMs: (input) =>
      input.when === undefined ? null : parts.waits.pickExpiresAtMs(input.when),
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

      const choice = pickGivenChoice(task.definition, parts.options.settingTools);
      const tools = pickGivenTools(readTaskTools(parts), choice);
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

// The card shows all that the create asks for, because you can give it another name there, which makes a
// new task of it. When it repeats a task, the card says what that one keeps. Only a create with a when
// can repeat a task, so any other opens none, and a forget of one leaves its card.
async function readCard(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  input: CreateTaskInput,
  fresh: WholeDefinition | null | undefined,
): Promise<Description> {
  invariant(fresh !== undefined);

  const named = input.when === undefined ? null : await readNamedTask(tx, input.name);

  const accounts = await readAccounts(tx, parts);

  const base = buildCreatedDefinition(
    { startsOn: input.when?.on ?? null },
    { accounts, onlyUses: [] },
    tx.nowMs,
  );

  const definition = fresh ?? base;
  const repeated = named?.words.brief === input.brief ? named.task.definition : null;

  const given = collectChangedFields(base, definition).filter(
    (one): one is Exclude<SettingField, 'actions'> => one !== 'actions',
  );

  return {
    sentence: input.ongoing === true ? 'Create an ongoing task' : 'Create a task',
    ...(input.accounts === undefined ? {} : { basis: JSON.stringify(definition.accounts) }),
    fields: [
      { label: 'Name', value: input.name, edit: { path: ['name'], kind: 'text' } },
      { label: 'Brief', value: input.brief, edit: { path: ['brief'], kind: 'text' } },
      ...(input.when === undefined
        ? []
        : [{ label: 'Starts on', value: await readWhenText(tx, parts, input.when) }]),
      ...(repeated === null
        ? []
        : [
            {
              label: 'Already there',
              value:
                'An open task has this name and brief. It gets this start, and keeps all else that it has. Only under another name does this make a new task, with what follows.',
            },
            { label: 'Tools it keeps', value: formatSetting(repeated, 'actions', accounts) },
          ]),
      ...['actions' as const, ...given].map((one) => ({
        label: SETTING_LABELS[one],
        value: formatSetting(definition, one, accounts),
      })),
    ],
  };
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
    });

    return changed.kind === 'refused'
      ? changed
      : { kind: 'written', task: plan.task, rules: changed.rules };
  }

  const task = await writeCreated(tx, input, {
    plan,
    startedIn: findAskingThread(cause) ?? parts.options.threadID,
  });

  const refused = when === null ? null : await writeTaskWait(tx, parts, task, { when, cause });

  if (refused !== null) {
    return { kind: 'refused', sentence: refused };
  }

  await writeFirstThread(tx, parts, task);

  const rules = await writeOffer(tx, parts, task, cause);

  return { kind: 'written', task, rules };
}

interface Asked {
  readonly plan: Extract<CreatePlan, { readonly kind: 'new' }>;

  // The thread that asked for the task.
  readonly startedIn: string;
}

async function writeCreated(
  tx: WriteTx<TasksScope>,
  input: CreateTaskInput,
  asked: Asked,
): Promise<TaskItem> {
  const plan = asked.plan;
  const subject = tx.newSubject(TASK_SUBJECT_TYPE);

  await tx.append({
    kind: TASK_KINDS.created,
    subject,
    clear: {
      isOngoing: input.ongoing === true,
      definition: storedDefinition.parse(plan.definition),
      startedBy: plan.starter?.task_id ?? null,
      startedIn: asked.startedIn,
    },
    payload: {
      name: input.name,
      brief: input.brief,
      when: toStoredWhen(input.when),
      places: [...plan.definition.places],
    },
  });

  const task = await readTask(tx, subject.id);

  invariant(task !== null, 'a task has a row once it was created');

  return task;
}

function toStoredWhen(when: When | undefined): { on: string; match: When['match'] } | null {
  return when === undefined ? null : { on: when.on, match: when.match };
}

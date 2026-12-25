import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, Operation, ReadTx, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { parseActions } from '../choice/parse-actions.ts';
import { pickGivenTools } from '../choice/pick-given-tools.ts';
import { pickWaitOperations } from '../choice/pick-wait-operations.ts';
import { TASK_KINDS } from '../constants.ts';
import { readTaskGrant } from '../grant/read-task-grant.ts';
import { createTaskInput } from '../inputs/create-task-input.ts';
import type { CreateTaskInput } from '../inputs/create-task-input.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { writeBrief } from '../runs/write-brief.ts';
import { writeOneOffOpened } from '../runs/write-one-off-opened.ts';
import { writeThreadOpened } from '../runs/write-thread-opened.ts';
import { readNamedTask } from '../state/read-named-task.ts';
import { readTask } from '../state/read-task.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import type { TaskAction, TaskParts } from '../types.ts';
import { createRefusal } from './create-refusal.ts';
import type { overLimitRefusal } from './create-refusal.ts';
import { readCreatePlan } from './read-create-plan.ts';

const words = z.array(z.string());

const proposedRules = z.object({
  changes: words,
  mayStillAsk: words,
  refused: words,
  elsewhere: z.string(),
});

const createTaskOutput = z.object({
  kind: z.literal('created'),
  taskID: field.id('tasks.task'),
  isRepeat: z.boolean(),
  sentence: z.string().optional(),
  tools: words,
  firstAtMs: field.time().nullable(),
  rules: proposedRules.nullable(),
});

type CreateTaskOutput = z.infer<typeof createTaskOutput>;

const DESCRIPTION = [
  'Creates a task that works on its own from your brief, and returns its taskID.',
  'Its report reaches you as a message after this turn.',
  'Use it for work that needs its own context or can run in the background, such as research, and for work that repeats, such as a weekly summary.',
  'When an open task may already cover the work, check tasks_list and send the work to it with tasks_message.',
  "When the result lists rule changes, nixie shows {{ owner.name }} one card for all of them, so don't ask for them yourself.",
  'To change when an open task starts, create it again with the same name and brief and a new when; nothing else about it changes.',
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
        .with({ kind: 'over-limit' }, (over) => describeOverLimit(over))
        .with({ kind: 'unknown-tools' }, () => 'The task asks for a tool that it may not use.')
        .with(
          { kind: 'already-open' },
          () => 'This task was already there, so nothing was created.',
        )
        .with({ kind: 'name-taken' }, { kind: 'wait-refused' }, (refused) => refused.sentence)
        .exhaustive(),

    // Looking for the name opens every open task, and the result holds nothing of the others.
    sources: (output, touched) =>
      touched.filter(
        (subject) => subject.type !== TASK_SUBJECT_TYPE || subject.id === output.taskID,
      ),
    check: async (input, tx) => {
      const plan = await readCreatePlan(tx, parts, input, tx.action.cause);

      return plan.kind === 'refused' || plan.kind === 'invalid' ? plan : undefined;
    },
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: input.ongoing === true ? 'Create an ongoing task' : 'Create a task',
      fields: [
        { label: 'Name', value: input.name, edit: { path: ['name'], kind: 'text' } },
        { label: 'Brief', value: input.brief, edit: { path: ['brief'], kind: 'text' } },
        { label: 'Tools', value: await readToolsShown(tx, input) },
        ...(input.when === undefined
          ? []
          : [{ label: 'Starts on', value: await readStartWords(tx, parts, input.when) }]),
      ],
    }),
    expiresAtMs: (input) =>
      input.when === undefined ? null : parts.waits.pickExpiresAtMs(input.when),
    apply: async (tx, input) => {
      const plan = await readCreatePlan(tx, parts, input, tx.action.cause);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      if (plan.kind === 'invalid') {
        return refuse({ kind: 'wait-refused', sentence: plan.message } as const);
      }

      const task =
        plan.kind === 'repeat' ? plan.task : await writeCreated(tx, parts, input, plan.actions);

      const waitRefusal = await writeWait(tx, parts, input, task);

      // Nothing is kept of a task that could not wait.
      if (waitRefusal !== null) {
        return refuse({ kind: 'wait-refused', sentence: waitRefusal } as const);
      }

      if (plan.kind === 'new') {
        await writeFirstThread(tx, parts, task, { hasWait: input.when !== undefined });
      }

      const wait = await parts.waits.read(tx.wired, task.task_id);

      const tools = pickGivenTools(readTaskTools(parts), parseActions(task.actions));

      return done({
        kind: 'created',
        taskID: toSubjectID(task.task_id, TASK_SUBJECT_TYPE),
        isRepeat: plan.kind === 'repeat',
        ...(plan.kind === 'repeat' && plan.sentence !== null ? { sentence: plan.sentence } : {}),
        tools: tools.map((tool) => tool.name),
        firstAtMs: wait?.nextAtMs ?? null,

        // a task that was there already had its card
        rules: plan.kind === 'new' ? await writeRulesOffered(tx, parts, task) : null,
      } as const);
    },
  };
}

function describeOverLimit(over: z.infer<typeof overLimitRefusal>): string {
  const most = over.limit === 'turns' ? `${String(over.max)} turns` : `$${String(over.max)}`;

  return `The limit of a task is at most ${most}, so nothing was created. Create it again with a lower one, or leave it out.`;
}

// The tools the task will have. A create that repeats a task leaves it the ones it was given. Only
// one with a when can repeat a task, so any other opens none, and a forget of one leaves its card.
async function readToolsShown(tx: ReadTx<TasksScope>, input: CreateTaskInput): Promise<string> {
  const named = input.when === undefined ? null : await readNamedTask(tx, input.name);

  const actions =
    named?.brief === input.brief ? parseActions(named.task.actions) : (input.actions ?? null);

  return actions?.join(', ') ?? 'Everything a task may use';
}

// What starts the task, in the words of the feature that offers the trigger, or as it is asked for when
// the feature has none.
async function readStartWords(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  when: NonNullable<CreateTaskInput['when']>,
): Promise<string> {
  const described = await parts.waits.describe(tx.wired, when);

  return described ?? `${when.on} ${JSON.stringify(when.match)}`;
}

async function writeCreated(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  input: CreateTaskInput,
  actions: readonly TaskAction[] | null,
): Promise<TaskItemRow> {
  const carriedID = parts.options.readCarriedTaskID?.() ?? null;

  const subject =
    carriedID === null
      ? tx.newSubject(TASK_SUBJECT_TYPE)
      : ({ type: TASK_SUBJECT_TYPE, id: carriedID } as const);

  await tx.append({
    kind: TASK_KINDS.created,
    subject,
    clear: {
      isOngoing: input.ongoing === true,
      actions: actions === null ? null : actions.map((action) => ({ ...action })),
      context: {
        persona: input.context?.persona !== false,
        memory: input.context?.memory !== false,
      },
      limits: { turns: input.limits?.turns ?? null, dollars: input.limits?.dollars ?? null },
    },
    copies: [],
    payload: { name: input.name, brief: input.brief },
  });

  const task = await readTask(tx, subject.id);

  invariant(task !== null, 'a task has a row once it was created');

  return task;
}

// Sets what the task waits for, under the task's ID. It returns why that is refused, or null.
async function writeWait(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  input: CreateTaskInput,
  task: TaskItemRow,
): Promise<string | null> {
  if (input.when === undefined) {
    return null;
  }

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  const set = await parts.waits.set(tx.wired, {
    key: task.task_id,
    when: input.when,
    cause: tx.action.cause,
    onlyUses: tx.action.onlyUses,
    copies: [subject],
    ...pickWaitOperations(parseActions(task.actions), input.when.on, parts.options.time),
  });

  if (set.kind === 'refused') {
    return set.reason;
  }

  if (task.wait_break !== null) {
    await tx.append({ kind: TASK_KINDS.waitSet, subject, clear: {} });
  }

  return null;
}

interface WaitFacts {
  readonly hasWait: boolean;
}

// An ongoing task has its one thread from the start, with its brief for the first run to read. A
// one-off that waits for nothing starts now.
async function writeFirstThread(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  facts: WaitFacts,
): Promise<void> {
  if (task.is_ongoing === 1) {
    const threadID = toTaskThreadID(task.task_id, null);

    await writeThreadOpened(tx, parts, task, threadID);
    await writeBrief(tx, parts, task, { threadID, wakes: false });

    return;
  }

  if (!facts.hasWait) {
    await writeOneOffOpened(tx, parts, task, { wakes: true });
  }
}

// Offers the user the rules that would let a task run without asking, and says what they are, for one that
// starts later or goes on and was given tools by name. The starter rules already let any other task read and make changes that can be undone,
// and a yes to every other tool at once would go unread.
async function writeRulesOffered(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  task: TaskItemRow,
): Promise<CreateTaskOutput['rules']> {
  const rules = parts.options.rules;

  if (rules === null || task.actions === null) {
    return null;
  }

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  const grant = await readTaskGrant(tx, parts, subject);

  if (grant?.runsAgain !== true) {
    return null;
  }

  // The new task outlives the task run that made it, so stopping that run must not close its card.
  const cause = tx.action.cause.filter((one) => one.type !== RUN_SUBJECT_TYPE);

  const proposal = await rules.offer(tx.wired, subject, grant, cause);

  return proposal === null
    ? null
    : {
        changes: [...proposal.changes],
        mayStillAsk: [...proposal.mayStillAsk],
        refused: [...proposal.refused],
        elsewhere: proposal.elsewhere,
      };
}

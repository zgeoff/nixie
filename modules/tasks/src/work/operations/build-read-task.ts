import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskTool, TasksScope } from '../../types.ts';
import { readAccounts } from '../choice/read-accounts.ts';
import { toAccountNames } from '../choice/to-account-names.ts';
import { toFieldLabel } from '../definition/to-field-label.ts';
import { readPendingChange } from '../grant/read-pending-change.ts';
import { passedView } from '../passed/passed-view.ts';
import { readPassed } from '../passed/read-passed.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import { readTask } from '../state/read-task.ts';
import { reportMode, storedMeters } from '../state/stored-definition.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import { taskCard } from '../state/work-schemas.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readTaskView } from '../view/read-task-view.ts';
import { readUnread, unreadMessage } from '../view/read-unread.ts';
import { readViewReader } from '../view/read-view-reader.ts';
import { taskView } from '../view/task-view.ts';
import { notFoundRefusal } from './change-refusal.ts';
import { readNameFields } from './read-name-fields.ts';

const PASSED_MOST = 20;
const names = z.array(z.string());
const usesView = z.record(z.string(), z.number());

const readTaskOutput = taskView.extend({
  // null once forgotten.
  brief: z.string().nullable(),
  when: field.trigger().nullable(),

  // What it was given by name, or null for everything a task may use.
  actions: names.nullable(),

  // What became of the card for all that it may do. none: it needs none. covered: the yes to the task
  // that started it covers it.
  card: taskCard,

  // Each part of a change that waits for the user's yes, or null when none waits.
  waitingChange: names.nullable(),

  // Where its tools may send, each as a kind and a place.
  places: names,

  // Each null takes the default as a run opens. uses is by the tool's name.
  limits: storedMeters.extend({ uses: usesView }),
  reports: reportMode,
  model: z.string().nullable(),
  skills: names.nullable(),
  accounts: names,
  ownNotes: z.boolean(),
  context: z.object({ persona: z.boolean(), memory: z.boolean() }),

  // The thread that works now, or worked last, or null before the first start.
  threadID: z.string().nullable(),

  // The last times that came late or went by.
  passed: z.array(passedView),

  // What it was sent between two starts, which its next start reads.
  unread: z.array(unreadMessage),
});

export function buildReadTask(
  parts: TaskParts,
): Operation<
  TasksScope,
  z.infer<typeof taskIDInput>,
  z.infer<typeof readTaskOutput>,
  z.infer<typeof notFoundRefusal>
> {
  return {
    description:
      'Reads one task in full: its whole brief, what starts it, its tools, places, limits, skills, model and accounts, how it reports, what it waits for, the last times that came late or were skipped, and the messages its next start will read. Use it before you change a task, or to say what a task does. For its past runs and their reports, use tasks_runs.',
    toolName: 'tasks_read',
    input: taskIDInput,
    output: readTaskOutput,
    refusal: notFoundRefusal,
    describeRefusal: () => 'There is no task with that ID.',
    impact: () => READS_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Read a task',
      fields: await readNameFields(tx, input.taskID),
    }),
    apply: async (tx, input) => {
      const task = await readTask(tx, input.taskID);

      if (task === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      const reader = await readViewReader(tx, parts, tx.action.actor);
      const view = await readTaskView(tx, parts, task, reader);
      const words = await readEventWords(tx, task.definition_event_id, parseDefinitionWords);
      const known = await readAccounts(tx, parts);

      const passed = await readPassed(tx, parts, {
        taskID: task.task_id,
        sinceMs: 0,
        limit: PASSED_MOST,
      });

      const unread = await readUnread(tx, task.task_id);
      const pending = await readPendingChange(tx, task.task_id);

      const definition = task.definition;

      return done({
        ...view,
        brief: words?.brief ?? null,
        when: words?.when ?? null,
        actions: definition.actions?.map((action) => action.name) ?? null,
        card: task.card,
        waitingChange: pending?.fields.map((one) => toFieldLabel(one)) ?? null,
        places: definition.places,
        limits: {
          turns: definition.limits.turns,
          dollars: definition.limits.dollars,
          uses: toUsesByTool(definition.limits.uses, readTaskTools(parts)),
        },
        reports: definition.report,
        model: definition.model,
        skills: definition.skills,
        accounts: toAccountNames(definition.accounts, known),
        ownNotes: definition.ownNotes,
        context: definition.context,
        threadID: await readLastThreadID(tx, task),
        passed: passed.map((time) => ({
          dueAtMs: time.dueAtMs,
          cameAtMs: time.cameAtMs,
          missed: time.missed,
          reason: time.reason,
        })),
        unread: [...unread],
      });
    },
  };
}

// A cap is kept by the operation it holds, and a caller knows that by its tool.
function toUsesByTool(
  uses: TaskDefinition['limits']['uses'],
  tools: readonly TaskTool[],
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(uses).map(([operation, most]) => [
      tools.find((tool) => tool.operation === operation)?.name ?? operation,
      most,
    ]),
  );
}

async function readLastThreadID(tx: ReadTx<TasksScope>, task: TaskItem): Promise<string | null> {
  if (task.thread_id !== null) {
    return task.thread_id;
  }

  const last = await tx.db
    .selectFrom('tasks_runs')
    .select('thread_id')
    .where('task_id', '=', task.task_id)
    .orderBy('opened_seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return last?.thread_id ?? null;
}

import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { taskStatus } from '../operations/pick-task-status.ts';

// What started a run: the trigger, when that was due, and whether it came late.
export const startedByView = z.object({
  on: z.string(),
  dueAtMs: field.time().nullable(),
  isLate: z.boolean(),
});

// What a run used.
export const usedView = z.object({
  turns: z.number(),

  // What its requests cost in US dollars, as far as nixie knows, or null when it knows none of it.
  dollars: z.number().nullable(),

  // How many of its requests dollars leaves out, because nixie can't tell what they cost.
  unpriced: z.int(),
});

const openRunView = z.object({
  runID: field.id('tasks.run'),

  // The thread it works in, whose turn an interrupt ends.
  threadID: z.string(),
  openedAtMs: field.time(),
  startedBy: startedByView.nullable(),
  used: usedView,
});

const waitedForView = z.object({
  kind: z.enum(['card', 'answer', 'trigger']),
  what: z.string(),
  sinceMs: field.time().nullable(),
});

const taskNameView = z.object({ taskID: field.id('tasks.task'), name: z.string() });

// One task as the list and a read of it show it.
export const taskView = z.object({
  taskID: field.id('tasks.task'),
  name: z.string().nullable(),

  // The start of the brief, on one line. Another task can have written it, so a surface marks it.
  about: field.outsideText().nullable(),
  isOngoing: z.boolean(),
  state: taskStatus,

  // Whether its model is being asked now. A pause lets that request end.
  isAsking: z.boolean(),

  // Whether a pause or a restore of all of nixie holds it, and no pause of its own does. A task that
  // was resumed by itself goes on through the pause of the rest.
  isPausedByNixie: z.boolean(),
  tools: z.array(z.string()),

  // The trigger that starts it, by its name and in words, or null for none, and when that comes next,
  // where nixie knows.
  startsOn: z.string().nullable(),
  startsWhen: z.string().nullable(),
  nextAtMs: field.time().nullable(),

  // The trigger behind startsOn, whose next time can be skipped or moved.
  triggerID: field.id('threads.wait').nullable(),

  // What its last run reported, or why it ended itself.
  // It can repeat what the task read outside, so a surface marks it.
  report: field.outsideText().nullable(),

  // What keeps it from working, or null.
  problem: z.string().nullable(),

  // The run that is open now.
  run: openRunView.nullable(),

  // What the task waits for, and the tasks that asked this one and wait for its answer.
  waitsFor: z.array(waitedForView),
  waitedForBy: z.array(taskNameView),

  // The task that started it, or null for the user and the conversation.
  startedBy: taskNameView.nullable(),

  // How many of its actions are queued or begun.
  openActions: z.int(),
  lastActiveAtMs: field.time(),
  createdAtMs: field.time(),
  endedAtMs: field.time().nullable(),
});

export type TaskView = z.infer<typeof taskView>;

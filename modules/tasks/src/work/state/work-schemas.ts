import { z } from 'zod';
import { runMeter } from './run-meter.ts';
import { storedActions, storedDefinition, storedMeters } from './stored-definition.ts';

const text = z.string();
const flag = z.boolean();
const count = z.number();
const skipReason = z.enum(['held', 'working']);
const waitBreak = z.enum(['match', 'source-gone', 'refused', 'missed', 'held']);
const runOutcome = z.enum(['done', 'failed', 'stopped']);
const endState = z.enum(['done', 'failed', 'stopped', 'ended', 'skipped']);

// What became of the card for all that a task may do. none: it needs none. waiting: no start works until
// the user answers. covered: the yes to the task that started it covers it.
export const taskCard = z.enum(['none', 'waiting', 'yes', 'no', 'covered']);

const changedField = z.enum([
  'brief',
  'when',
  'actions',
  'places',
  'persona',
  'memory',
  'turns',
  'dollars',
  'uses',
  'report',
  'model',
  'skills',
  'accounts',
  'ownNotes',
]);

const startedBy = z.object({ on: text, dueAtMs: count.nullable(), isLate: flag });

// What each event of a task and its runs holds in the clear: IDs, counts and states.
export const WORK_SCHEMAS = {
  // startedBy has the task that started it and each task above that, the nearest first.
  created: z.object({ isOngoing: flag, definition: storedDefinition, startedBy: z.array(text) }),

  // askedBy is the actor that asked for a change which waited for a yes, and null for any other.
  changed: z.object({
    fields: z.array(text),
    definition: storedDefinition,
    askedBy: text.nullable(),
  }),

  // threadID is the new thread of an ongoing task that came back, and null for any other undo.
  undone: z.object({ changeID: text, isReopened: flag, threadID: text.nullable() }),
  runOpened: z.object({
    taskID: text,
    threadID: text,
    limits: storedMeters,
    startedBy: startedBy.nullable(),

    // Whether it waits until the user answers the task's card.
    isCardHeld: flag,
  }),

  // A run that waited for the card works by what the task has now.
  runRenewed: z.object({ taskID: text, limits: storedMeters }),
  cardSet: z.object({ card: taskCard }),

  // fields are the parts that change, and definition holds each as it will be. cause is that of the
  // action that asked. undoes is the change that it takes back, or null.
  changeWaits: z.object({
    fields: z.array(changedField),
    definition: storedDefinition,
    cause: z.array(z.object({ type: text, id: text })),
    undoes: text.nullable(),
  }),
  changeDropped: z.object({}),

  // The task that started this run's task waits for it no more.
  starterFreed: z.object({}),
  replied: z.object({ runID: text }),
  runEnded: z.object({ outcome: runOutcome }),
  ended: z.object({ state: endState }),
  skipped: z.object({ waitID: text, reason: skipReason }),
  waitBroken: z.object({ reason: waitBreak }),
  waitSet: z.object({ waitID: text }),
  metered: z.object({ turns: count, dollars: count }),

  // replyID is the event that keeps the words of the reply that was the report.
  reported: z.object({ replyID: text }),
  limitReached: z.object({ meter: runMeter }),

  // null once a price is there again, which raises no limit.
  limitsRaised: z.object({ limits: storedMeters.nullable() }),
  toolGone: z.object({ runID: text, actions: storedActions }),
  transcriptErased: z.object({ threadID: text }),

  // asked is a task's ID, or the thread that hears reports.
  // messageKey is the key that the question was delivered under.
  asked: z.object({ taskID: text, asked: text, messageKey: text }),

  // isUnheard: the answer came past the limit on wakes, and the task sleeps on.
  askClosed: z.object({
    asked: text,
    why: z.enum(['answered', 'user-wrote', 'ended']),
    isUnheard: flag,
  }),

  // from is the task that wrote, or null for the conversation or the user, whom by names.
  messageKept: z.object({
    from: text.nullable(),
    by: z.enum(['task', 'thread', 'user']),

    // The thread that wrote, or null for the user.
    threadID: text.nullable(),

    // null for what became of a task, which nixie itself tells the task that started it.
    actionID: text.nullable(),
  }),

  // A message that one thread sent another and that woke nobody.
  messageUnwoken: z.object({ messageID: text }),

  // The model a run took in place of one that is gone, or null for the usual one.
  modelTaken: z.object({ model: text.nullable() }),
};

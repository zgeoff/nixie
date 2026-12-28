import { z } from 'zod';
import { storedActions, storedDefinition } from './stored-definition.ts';

const text = z.string();
const flag = z.boolean();
const count = z.number();
const skipReason = z.enum(['held', 'working']);
const waitBreak = z.enum(['match', 'source-gone', 'refused', 'missed', 'forgotten', 'held']);
const runOutcome = z.enum(['done', 'failed', 'stopped']);
const endState = z.enum(['done', 'failed', 'stopped', 'ended', 'skipped']);
const startedBy = z.object({ on: text, dueAtMs: count.nullable(), isLate: flag });

// What each event of a task and its runs holds in the clear: IDs, counts and states.
export const WORK_SCHEMAS = {
  // startedBy is the task that started it, or null for the user and the conversation.
  created: z.object({
    isOngoing: flag,
    definition: storedDefinition,
    startedBy: text.nullable(),

    // The thread that asked for it, which for the user alone is the conversation. A task from before
    // nixie kept this has none, and only the user, the conversation or a task could start one then.
    startedIn: text.exactOptional(),
  }),

  // covered is what the task still has of what the user's rules last covered, or null before they
  // covered all of it.
  changed: z.object({
    fields: z.array(text),
    definition: storedDefinition,
    covered: storedDefinition.nullable(),
  }),

  // threadID is the new thread of an ongoing task that came back, and null for any other undo.
  undone: z.object({ changeID: text, isReopened: flag, threadID: text.nullable() }),
  runOpened: z.object({ taskID: text, threadID: text, startedBy: startedBy.nullable() }),
  replied: z.object({ runID: text }),
  runEnded: z.object({ outcome: runOutcome }),
  ended: z.object({ state: endState }),
  skipped: z.object({ waitID: text, reason: skipReason }),
  waitBroken: z.object({ reason: waitBreak }),
  waitSet: z.object({ waitID: text }),

  // dollars is null when nixie can't tell what the request cost.
  metered: z.object({ turns: count, dollars: count.nullable() }),

  // replyID is the event that keeps the words of the reply that was the report.
  reported: z.object({ replyID: text }),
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

  // The model a run took in place of one that is gone, or null for the usual one.
  modelTaken: z.object({ model: text.nullable() }),
};

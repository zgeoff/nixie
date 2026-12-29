import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { endedAs, renderEndedAs } from './ended-as.ts';
import { renderLastError } from './render-last-error.ts';
import { renderStartedEnded } from './render-started-ended.ts';
import { renderStartedFailed } from './render-started-failed.ts';

const named = z.object({ name: z.string(), text: z.string() });
const goneActions = z.object({ actions: z.array(z.string()) });

// The brief stands for the user's words, so the task reads it as theirs. The task works on one brief at a
// time, so nothing behind it joins its request.
const brief = threads.messages.type({
  hasWords: true,
  endsBatch: true,
  pickShownAs: () => 'owner',
  value: z.object({ text: field.ownerText() }),
});

// The brief that takes the place of an ongoing task's, which reads as the first one did.
const newBrief = threads.messages.type({
  pickShownAs: () => 'owner',
  value: z.object({ text: field.ownerText() }),
  formatWords: (shown) => `Your brief changed. It now says:\n\n${shown.text}`,
});

const starterBrief = z.object({ starterID: field.id(TASK_SUBJECT_TYPE), text: z.string() });

// The brief that another task wrote, which reads as that task's words.
const startedBrief = threads.messages.type({
  hasWords: true,
  endsBatch: true,
  pickShownAs,
  value: starterBrief,
  formatWords: (shown) =>
    `The task ${shown.starterID} started you. Your brief from it:\n\n${shown.text}`,
});

const startedNewBrief = threads.messages.type({
  pickShownAs,
  value: starterBrief,
  formatWords: (shown) =>
    `Your brief changed back to the one from the task ${shown.starterID}, which started you:\n\n${shown.text}`,
});

// How far back a start looks, for a brief that says "since last time".
const started = threads.messages.type({
  isForThread: true,
  value: z.object({
    // false when nothing started the task before, and sinceMs is when it was made.
    hasEarlier: z.boolean(),
    sinceMs: field.time(),
    atMs: field.time(),
  }),
  formatWords: (shown) =>
    `${shown.hasEarlier ? 'The start before this one was' : 'This is the first start, and the task was made'} at ${shown.sinceMs}. This start is at ${shown.atMs}. For what is new since last time, read from the first time up to the second.`,
});

// Tells a task that whoever it asked won't answer any more.
const askEnded = threads.messages.type({
  isForThread: true,
  pickShownAs,
  value: z.object({ name: z.string().nullable(), state: endedAs }),
  formatWords: (shown) =>
    `${shown.name === null ? 'A task' : `The task "${shown.name}"`} that you asked ${renderEndedAs(shown.state, 'finished without answering')}, so no answer will come. Go on without it.`,
});

// Older reports have only the name and words.
const reported = named.extend({ taskID: field.id(TASK_SUBJECT_TYPE).exactOptional() });

// What a run came to, in its own last words.
const report = threads.messages.type({
  pickShownAs,
  value: reported.extend({ replyMessageID: z.string().exactOptional() }),
  formatWords: (shown) =>
    `Report from the task "${shown.name}"${formatTaskID(shown.taskID)}:\n\n${shown.text}`,
  formatUserWords: (shown) => `Report from the task "${shown.name}":\n\n${shown.text}`,
});

const failure = z.object({
  name: z.string(),

  // Why, in nixie's own words.
  text: z.string(),

  // The provider's own words for the last request that failed.
  lastError: field.outsideText().nullable(),
});

const failed = threads.messages.type({
  pickShownAs,
  value: failure,
  formatWords: (shown) =>
    `The task "${shown.name}" failed and did no more work.\n\n${shown.text}${renderLastError(shown.lastError)}`,
});

// What the run goes without, each in words of its own. It reads as news, which a turn tells before any
// message, so the run knows it before its work even when a message opened the run.
const toolGone = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: goneActions,
  formatWords: (shown) => shown.actions.map((action) => `${action}.`).join(' '),
});

// Tells a one-off that a message from the user ended what it waited for with no end.
const waitsStopped = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ count: z.int().positive() }),
  formatWords: (shown) =>
    shown.count === 1
      ? 'A message came for you, so nixie stopped your trigger that had no end. Set it again if you still need it.'
      : `A message came for you, so nixie stopped your ${String(shown.count)} triggers that had no end. Set again any that you still need.`,
});

// The same news for the task that started one, whose page shows it as words.
const startedReport = threads.messages.type({
  hasWords: true,
  pickShownAs,
  value: reported,
  formatWords: (shown) =>
    `Report from the task "${shown.name}"${formatTaskID(shown.taskID)}, which you started:\n\n${shown.text}`,
});

const startedFailed = threads.messages.type({
  hasWords: true,
  pickShownAs,
  value: failure,
  formatWords: renderStartedFailed,
});

// Tells the starter that a run ended without a report. reason is the task's own, or null.
const startedEnded = threads.messages.type({
  hasWords: true,
  pickShownAs,
  value: z.object({
    name: z.string().nullable(),
    state: endedAs,
    isForConversation: z.literal(true).exactOptional(),
    reason: z.string().nullable(),

    // The same news as the page of the task that started it shows.
    text: z.string(),
  }),
  formatWords: (shown) =>
    shown.isForConversation === true ? shown.text : renderStartedEnded(shown),
});

const said = threads.messages.type({
  pickShownAs,
  value: named,
  formatWords: (shown) => `Message from the task "${shown.name}":\n\n${shown.text}`,
});

// The same between two tasks. It holds words, so the record of the thread that got it shows it.
const told = threads.messages.type({
  hasWords: true,
  pickShownAs,
  value: reported,
  formatWords: (shown) =>
    `Message from the task "${shown.name}"${formatTaskID(shown.taskID)}:\n\n${shown.text}`,
});

const ended = threads.messages.type({
  pickShownAs,
  value: z.object({ name: z.string(), reason: z.string() }),
  formatWords: (shown) => `The task "${shown.name}" ended itself: ${shown.reason}`,
});

const waitBroken = threads.messages.type({
  pickShownAs,
  value: z.object({ name: z.string(), reason: z.string() }),
  formatWords: (shown) =>
    `The trigger that starts the task "${shown.name}" is in trouble: ${shown.reason}`,
});

const startMissed = threads.messages.type({
  pickShownAs,
  value: z.object({ name: z.string() }),
  formatWords: (shown) =>
    `The task "${shown.name}" missed its only start time while it was held. If it should still run, send it a message or set a new time.`,
});

// A one-off is paused before its only start as nothing else holds it then.
const skipped = threads.messages.type({
  pickShownAs,
  value: z.object({ name: z.string() }),
  formatWords: (shown) =>
    `The task "${shown.name}" ended, because its only start time passed while it was paused. If it should still run, create it again.`,
});

// The messages tasks sends, by the name each is delivered under.
export const TASK_MESSAGE_TYPES = {
  brief,
  newBrief,
  startedBrief,
  startedNewBrief,
  started,
  askEnded,
  report,
  failed,
  toolGone,
  waitsStopped,
  startedReport,
  startedFailed,
  startedEnded,
  said,
  told,
  ended,
  waitBroken,
  startMissed,
  skipped,
} as const;

// The element that a model reads each in, as the messages of a task.
function pickShownAs(): string {
  return 'task-messages';
}

function formatTaskID(taskID: string | undefined): string {
  return taskID === undefined ? '' : ` (\`${taskID}\`)`;
}

import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { renderLimitNotice } from '../../limits/render-limit-notice.ts';
import { runMeter } from '../state/run-meter.ts';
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
  value: z.object({ name: z.string().nullable(), state: endedAs }),
  formatWords: (shown) =>
    `${shown.name === null ? 'A task' : `The task "${shown.name}"`} that you asked ${renderEndedAs(shown.state, 'finished without answering')}, so no answer will come. Go on without it.`,
});

// What a run came to, in its own last words.
const report = threads.messages.type({
  pickShownAs,
  value: named,
  formatWords: (shown) => `Report from the task "${shown.name}":\n\n${shown.text}`,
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

const limited = threads.messages.type({
  pickShownAs,
  value: z.object({
    name: z.string(),
    meter: runMeter,
    usedTurns: z.int(),
    limitTurns: z.int().nullable(),

    // Why the run's turn failed as well, in nixie's own words.
    failure: z.string().nullable(),
    ownerName: z.string(),
    lastError: field.outsideText().nullable(),
  }),
  formatWords: (shown) =>
    `${renderLimitNotice(shown, shown.ownerName)}${renderLastError(shown.lastError)}`,
  formatUserWords: (shown) =>
    `${renderLimitNotice(shown, null)}${renderLastError(shown.lastError)}`,
});

// ownerName is the user's name at the start of a sentence.
const raised = threads.messages.type({
  isForThread: true,
  value: z.object({ ownerName: z.string() }),
  formatWords: (shown) => `${shown.ownerName} raised your limits. Go on with the work.`,
});

// What the run goes without, each in words of its own. It reads as news, which a turn tells before any
// message, so the run knows it before its work even when a message opened the run.
const toolGone = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: goneActions,
  formatWords: (shown) => shown.actions.map((action) => `${action}.`).join(' '),
});

// The same news for the task that started one, whose page shows it as words.
const startedReport = threads.messages.type({
  hasWords: true,
  pickShownAs,
  value: named,
  formatWords: (shown) =>
    `Report from the task "${shown.name}", which you started:\n\n${shown.text}`,
});

const startedFailed = threads.messages.type({
  hasWords: true,
  pickShownAs,
  value: failure,
  formatWords: renderStartedFailed,
});

// Tells a task that one it started ended with no report. reason is the task's own, or null.
const startedEnded = threads.messages.type({
  hasWords: true,
  pickShownAs,
  value: z.object({ name: z.string().nullable(), state: endedAs, reason: z.string().nullable() }),
  formatWords: renderStartedEnded,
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
  value: named,
  formatWords: (shown) => `Message from the task "${shown.name}":\n\n${shown.text}`,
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

// What became of a change that gave a task more, so it waited for the user. ownerName is the user's name
// at the start of a sentence.
const changeAnswered = threads.messages.type({
  pickShownAs,
  value: z.object({
    name: z.string(),
    ownerName: z.string(),
    answer: z.enum(['yes', 'no']),

    // Why it couldn't apply after a yes, or null.
    refusal: z.string().nullable(),
  }),
  formatWords: (shown) => renderChangeAnswer(shown, shown.ownerName),
  formatUserWords: (shown) => renderChangeAnswer(shown, 'You'),
});

// The messages tasks sends, by the name each is delivered under.
export const TASK_MESSAGE_TYPES = {
  brief,
  newBrief,
  started,
  askEnded,
  report,
  failed,
  limited,
  raised,
  toolGone,
  startedReport,
  startedFailed,
  startedEnded,
  said,
  told,
  ended,
  waitBroken,
  startMissed,
  skipped,
  changeAnswered,
} as const;

// The element that a model reads each in, as the messages of a task.
function pickShownAs(): string {
  return 'task-messages';
}

interface ChangeAnswer {
  readonly name: string;
  readonly answer: 'yes' | 'no';
  readonly refusal: string | null;
}

function renderChangeAnswer(shown: ChangeAnswer, owner: string): string {
  if (shown.answer === 'no') {
    return `${owner} said no to the change of the task "${shown.name}", so it goes on as it was.`;
  }

  return shown.refusal === null
    ? `${owner} agreed to the change of the task "${shown.name}", so it applies now.`
    : `${owner} agreed to the change of the task "${shown.name}", but it goes on as it was: ${shown.refusal}`;
}

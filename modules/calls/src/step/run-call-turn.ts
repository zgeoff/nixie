import type { LogRecord } from '@heynixie/log/records';
import { readRecords, readThreadNewestFirst } from '@heynixie/log/records';
import { probeOpenProposalSince } from '@heynixie/proposals';
import type { CallStep } from '@heynixie/sessions/runner';
import { buildStepRunID, readCallTask, taskStepStartedCodec } from '@heynixie/tasks/runner';
import type { StepInput, StepResult, TasksContext } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import type { TurnAnswer } from '../hand-off/send-turn-answer';
import { callHandedOffCodec } from '../record/call-handed-off-codec';
import type { Call, TurnOutcome } from '../types';
import { readCall } from '../utils/read-call';
import { renderNoSummaryReport } from '../utils/render-no-summary-report';
import { readCallOutcomes } from './read-call-outcomes';
import type { TurnReplies } from './read-turn-replies';
import { readTurnReplies } from './read-turn-replies';
import { writeCallReportCopies } from './write-call-report-copies';

// What a call's turns do beside the model turn, which the server fills from the call's context.
export interface CallTurnHooks {
  // sends a turn's answer to the speech layer when the turn ends
  readonly answer: (answer: TurnAnswer) => Promise<void>;

  // closes the hand-offs of a turn the user cut, with no answer and no holding line
  readonly closeCutHandOffs: (callID: string, handOffIDs: readonly string[]) => void;

  // ends the call once the turn's answers are sent, when the turn asked to hang up
  readonly endTurn: (callID: string) => Promise<void>;
}

// Reads the call that the task holds, then runs its turn. A step of a ring that no device answered,
// whether it still rings or has ended, runs no turn and starts no sandbox, so a ring that nobody
// answers costs nothing.
export async function runCallStep(step: CallStep, hooks: CallTurnHooks): Promise<StepResult> {
  const call = await readCallTask(step.context, step.input.taskID);

  invariant(call !== null, `the task ${step.input.taskID} is no call's`);

  const state = await readCall(step.context.log.writer.db, call.callID);

  if (state !== null && isUnansweredRing(state)) {
    return {
      next: 'wait',
      records: [],
      acknowledged: [],
      run: { activity: 'none' },
      sessionBoundary: step.input.sessionBoundary,
    };
  }

  return runCallTurn({
    context: step.context,
    hooks,
    input: step.input,
    callID: call.callID,
    runTurn: step.runTurn,
  });
}

export interface CallTurn {
  readonly context: Pick<TasksContext, 'log'>;
  readonly hooks: CallTurnHooks;
  readonly input: StepInput;
  readonly callID: string;

  // runs the model turn of the call's step
  readonly runTurn: () => Promise<StepResult>;
}

// One step of a call's thread. A hand-off's turn answers the speech layer when it ends, and then
// ends the call when the turn asked to hang up. The turn that carries the closing marker reports
// its reply to the conversation as the call's summary.
export async function runCallTurn(turn: CallTurn): Promise<StepResult> {
  const isClosing = turn.input.inbox.some((record) => record.kind === 'call.closing');

  const ended = await turn
    .runTurn()
    .then((result) => ({ result, error: null }))
    .catch((error: unknown) => ({ result: null, error }));

  if (isClosing) {
    return writeClosing(turn, ended.result);
  }

  if (ended.result === null) {
    const landed = await readLandedHandOffs(turn);

    await sendAnswers(turn, [...pickHandOffIDs(turn.input.inbox), ...pickHandOffIDs(landed)], {
      replies: { texts: [], lastReplyRecordID: null },
      outcome: 'failed',
    });

    await turn.hooks.endTurn(turn.callID);

    throw ended.error;
  }

  // A turn that the user cut writes no answer: the speech layer stopped speaking it, so the
  // hand-offs it took close with no answer and no holding line. A hand-off that landed during the
  // cut turn stays unread, so the next turn answers it.
  if (turn.input.interrupt.aborted) {
    return releaseLiveHandOffs(turn, ended.result);
  }

  const replies = await readTurnReplies(
    turn.context,
    turn.input.taskID,
    buildStepRunID(turn.input),
  );

  const isLimited = ended.result.run?.limit !== undefined;

  const handOffIDs = await readTakenHandOffs(turn, ended.result, isLimited);

  // A turn that ends on a proposal claims no outcome: the user has not answered it yet. A turn that
  // passed a limit did not finish, so it is failed even when it left a proposal.
  const isProposed = await probeOpenProposalSince(turn.context.log.writer.db, {
    taskID: turn.input.taskID,
    afterSequence: await readStepFirstStart(turn),
  });

  await sendAnswers(turn, handOffIDs, {
    replies,
    outcome: pickTurnOutcome({ isLimited, isProposed }),
  });

  await turn.hooks.endTurn(turn.callID);

  return ended.result;
}

async function writeClosing(turn: CallTurn, result: StepResult | null): Promise<StepResult> {
  const replies =
    result === null
      ? null
      : await readTurnReplies(turn.context, turn.input.taskID, buildStepRunID(turn.input));

  const native = turn.input.inbox.some(
    (entry) => entry.kind === 'call.closing' && entry.payload['native'] === true,
  );

  const summary = replies?.texts.join('\n\n').trim() ?? '';

  const fallback =
    native && summary === '' ? await readCallOutcomes(turn.context.log, turn.input.taskID) : [];

  const body =
    summary === ''
      ? [renderNoSummaryReport(turn.callID, turn.input.taskID), ...fallback].join('\n')
      : `${summary}\n\nCall transcript: log.read({ thread: "${turn.input.taskID}" }).`;

  return {
    ...(result ?? { records: [], acknowledged: turn.input.inbox.map((record) => record.sequence) }),
    next: 'done',
    isFinal: true,
    sessionBoundary: result?.sessionBoundary ?? turn.input.sessionBoundary,
    messages: [
      {
        to: conversationTaskID,
        kind: 'report',
        ...(native
          ? {
              writeBeside: (tx, messageID) =>
                writeCallReportCopies(tx, turn.context.log, turn.input.taskID, messageID),
            }
          : {}),
        body,
        replyTo: null,

        // the ended notice told the conversation a summary follows, so the summary wakes it
        wake: true,
      },
    ],
  };
}

// The hand-offs that landed on the call's thread after the turn's starting inbox. A turn that threw
// has no result to say which of them it took, so each one counts.
async function readLandedHandOffs(turn: CallTurn): Promise<readonly LogRecord[]> {
  const entries = await readRecords(turn.context.log, {
    afterSequence: Math.max(0, ...turn.input.inbox.map((record) => record.sequence)),
    thread: turn.input.taskID,
    kinds: [callHandedOffCodec.kind],
    limit: 1000,
  });

  return entries.map((entry) => entry.record);
}

interface AnswerOptions {
  readonly replies: TurnReplies;
  readonly outcome: TurnOutcome;
}

// The turn's one answer goes to each hand-off it took, oldest first, so each hand-off gets exactly
// one answer and the newest one is the last the speech layer hears.
async function sendAnswers(
  turn: CallTurn,
  handOffIDs: readonly string[],
  options: AnswerOptions,
): Promise<void> {
  for (const handOffID of handOffIDs) {
    await turn.hooks.answer({
      callID: turn.callID,
      taskID: turn.input.taskID,
      handOffID,
      replies: options.replies.texts,
      replyRecordID: options.replies.lastReplyRecordID,
      outcome: options.outcome,
    });
  }
}

function pickHandOffIDs(records: readonly LogRecord[]): readonly string[] {
  return records
    .filter((entry) => entry.kind === callHandedOffCodec.kind)
    .map((entry) => callHandedOffCodec.decode(entry.payload).handOffID);
}

// A cut turn sends no answer, so a hand-off it took live goes back to the inbox unread, and each
// one it started with closes.
async function releaseLiveHandOffs(turn: CallTurn, result: StepResult): Promise<StepResult> {
  const acknowledged = new Set(result.acknowledged);

  turn.hooks.closeCutHandOffs(
    turn.callID,
    pickHandOffIDs(turn.input.inbox.filter((record) => acknowledged.has(record.sequence))),
  );

  const live = await readLiveHandOffs(turn, result);

  if (live.length === 0) {
    return result;
  }

  const released = new Set(live.map((record) => record.sequence));

  return {
    ...result,
    next: 'continue',
    acknowledged: result.acknowledged.filter((sequence) => !released.has(sequence)),
  };
}

// The hand-offs the step acknowledged that its starting inbox did not hold.
async function readLiveHandOffs(turn: CallTurn, result: StepResult): Promise<readonly LogRecord[]> {
  const known = new Set(turn.input.inbox.map((record) => record.sequence));

  const liveSequences = result.acknowledged.filter((sequence) => !known.has(sequence));

  if (liveSequences.length === 0) {
    return [];
  }

  const entries = await readRecords(turn.context.log, {
    afterSequence: 0,
    thread: turn.input.taskID,
    kinds: [callHandedOffCodec.kind],
    sequences: liveSequences,
    limit: liveSequences.length,
  });

  return entries.map((entry) => entry.record);
}

// The hand-offs a turn took: those its inbox started with and those that landed during it, which
// the live inbox passed in and the step acknowledged. A turn that stopped at a limit took none, so
// it answers the hand-offs it was given with the fixed line.
async function readTakenHandOffs(
  turn: CallTurn,
  result: StepResult,
  isLimited: boolean,
): Promise<readonly string[]> {
  if (isLimited) {
    return pickHandOffIDs(turn.input.inbox);
  }

  const acknowledged = new Set(result.acknowledged);

  const starting = turn.input.inbox.filter((record) => acknowledged.has(record.sequence));

  const live = await readLiveHandOffs(turn, result);

  return pickHandOffIDs(
    [...starting, ...live].toSorted((earlier, later) => earlier.sequence - later.sequence),
  );
}

// The sequence of the first start of the turn's step, after which the turn's own records come. A
// step that reruns keeps its key, so its first attempt's records count, and a step that an earlier
// cut turn left a hand-off for has a key of its own, so that turn's records do not.
async function readStepFirstStart(turn: CallTurn): Promise<number> {
  const starts: number[] = [];

  for await (const record of readThreadNewestFirst(turn.context, turn.input.taskID, [
    taskStepStartedCodec.kind,
  ])) {
    if (taskStepStartedCodec.decode(record.payload).stepKey !== turn.input.stepKey) {
      break;
    }

    starts.push(record.sequence);
  }

  const first = starts.at(-1);

  invariant(first !== undefined, `the step ${turn.input.stepKey} has no start`);

  return first;
}

interface TurnOutcomeFacts {
  readonly isLimited: boolean;
  readonly isProposed: boolean;
}

function pickTurnOutcome(facts: TurnOutcomeFacts): TurnOutcome {
  if (facts.isLimited) {
    return 'failed';
  }

  return facts.isProposed ? 'proposed' : 'answered';
}

// A call the user started is answered as it starts, so only a ring can lack an answer.
function isUnansweredRing(call: Pick<Call, 'startedBy' | 'answeredAtMs'>): boolean {
  return call.startedBy === 'nixie' && call.answeredAtMs === null;
}

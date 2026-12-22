import { match } from 'ts-pattern';
import { LOOP_KINDS } from '../constants.ts';
import { renderHeadsUp } from '../render/render-heads-up.ts';
import { pickIdleWakeAtMs } from '../state/pick-idle-wake-at-ms.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import { writeIdleWake } from '../state/write-idle-wake.ts';
import type { LoopModel, LoopSettings } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { findCursor } from './find-cursor.ts';
import { hasStartedFresh, pickCurrentTranscript } from './pick-current-transcript.ts';
import { pickKnownTurn } from './pick-known-turn.ts';
import { collectOpenTurn, pickStep } from './pick-step.ts';
import type { OpenTurn, Step } from './pick-step.ts';
import { pickUnkeptAnswer } from './pick-unkept-answer.ts';
import { readModelRequest } from './read-model-request.ts';
import { readRecheckAtMs } from './read-recheck-at-ms.ts';
import { runCall } from './run-call.ts';
import { runCompaction } from './run-compaction.ts';
import { runContextRead } from './run-context-read.ts';
import { runCutCall } from './run-cut-call.ts';
import { runFreshUnread } from './run-fresh-unread.ts';
import { runInboxRead } from './run-inbox-read.ts';
import { runModelRequest } from './run-model-request.ts';
import { runRenewal } from './run-renewal.ts';
import { runSkippedCall } from './run-skipped-call.ts';
import { runTaskState } from './run-task-state.ts';
import { runUnreadJoin } from './run-unread-join.ts';
import { runUnreadTurn } from './run-unread-turn.ts';
import { sendRetryUpdate } from './send-retry-update.ts';
import type {
  KnownTurn,
  LoopRuntime,
  LoopThread,
  Moved,
  StepRun,
  StepRuntime,
  ThreadStep,
  WorkContext,
} from './types.ts';
import { writeAnswer } from './write-answer.ts';
import { writeLoopEvent } from './write-loop-event.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';
import { writeTurnEnd } from './write-turn-end.ts';

const MAX_STEPS_PER_ROUND = 100;

// The steps that send a request, or that the context window decides, wait for the thread's model.
const MODEL_STEPS: ReadonlySet<Step['kind']> = new Set(['request', 'compact', 'heads-up']);

// The steps with every call of the turn answered, so a message that came since can join it.
const JOINED_STEPS: ReadonlySet<Step['kind']> = new Set([
  'request',
  'context',
  'heads-up',
  'compact',
  'renew',
  'wait',
]);

export interface ThreadRoundEnd {
  // When the thread may next go on with no commit, or null when only a commit lets it.
  readonly nextAtMs: number | null;

  // Whether the work moved the thread on, so what it committed may let another thread go on. False
  // when an open turn needs a recheck, so a stopped tool use never runs again before its back-off.
  readonly hasMoved: boolean;
}

// Runs steps on one thread until it waits: for a new message, for a retry, or for the host to stop.
// Each step reads the records again, so it goes on from whatever the step before it committed.
export async function runThreadWork(
  ctx: WorkContext,
  runtime: LoopRuntime,
  thread: LoopThread,
): Promise<ThreadRoundEnd> {
  const surface = runtime.tools(thread);
  const threadStep = thread.step;

  // A step of the threads service lasts until its thread waits.
  const maxSteps = threadStep === undefined ? MAX_STEPS_PER_ROUND : Infinity;

  for (let count = 0; count < maxSteps && !ctx.signal.aborted; count += 1) {
    const read = await ctx.read(async (tx) => ({
      records: await readThreadRecords(tx, thread.threadID),
      nowMs: tx.nowMs,
    }));

    const records = pickCurrentTranscript(read.records);
    const turn = collectOpenTurn(records);
    const model = turn === null ? null : await runtime.modelFor(thread);
    const stepRuntime = buildStepRuntime(runtime, model);

    const facts = {
      settings: stepRuntime.settings,
      hasContext: runtime.context.length > 0,
      hasHeadsUp: thread.hasHeadsUp === true,
      keepsRetrying: thread.keepsRetrying === true,
      newMessageID: threadStep === undefined ? null : findJoinedMessageID(turn?.records ?? []),
      requestLimit:
        thread.requestLimit === undefined
          ? stepRuntime.settings.maxRequestsPerTurn
          : thread.requestLimit,
      scopeID: thread.scopeID ?? null,
      isScopeStrict: threadStep !== undefined,
      nowMs: read.nowMs,
    };

    const first = pickStep(records, facts);

    // Only a wait in an open turn asks whether a message waits, so idle work reads nothing more.
    let step =
      threadStep === undefined && first.kind === 'wait' && facts.keepsRetrying && model !== null
        ? pickStep(records, {
            ...facts,
            newMessageID: await readNewestMessageID(ctx, thread, records),
          })
        : first;

    const run: StepRun = {
      ctx,
      runtime: stepRuntime,
      thread,
      surface,
      records,
      allRecords: read.records,
    };

    const isStuck = step.kind === 'wait' || (model === null && MODEL_STEPS.has(step.kind));

    if (threadStep !== undefined && turn !== null && JOINED_STEPS.has(step.kind)) {
      const isFresh = hasStartedFresh(turn.records);

      const isMoved = await runJoiningUnread(run, threadStep, turn, { isFresh, isStuck });

      if (isMoved && !isFresh) {
        continue;
      }

      // The user started afresh, and the turn can't go on now, so it ends for what came since.
      if (isMoved) {
        step = { kind: 'end-turn', turnID: turn.turnID, end: { outcome: 'interrupted' } };
      }
    }

    if (threadStep !== undefined && turn !== null) {
      const known = resolveKnownTurn(threadStep, thread.threadID, turn);

      sendRetryUpdate(run, known, step, turn.records);

      // A rebuilt transcript holds none of the turn's calls, so it reads of none.
      if (step.kind === 'renew') {
        known.isCut = false;
      }

      if (step.kind === 'request' && known.isCut) {
        await runTaskState(run, threadStep, turn);

        known.isCut = false;
        continue;
      }
    }

    const recheckMs =
      threadStep === undefined
        ? runtime.settings.backOffMs
        : pickRecheckMs(records, read.nowMs, runtime.settings);

    // A thread with no model may get one with no commit, even while its turn waits to retry.
    if (model === null && (step.kind === 'wait' || MODEL_STEPS.has(step.kind))) {
      return endForRecheck(ctx, recheckMs);
    }

    const moved = await runStep(run, step);

    if (moved === 'recheck') {
      const ended = await endForRecheck(ctx, recheckMs);

      // A task's thread is unavailable right after the turn that ended the task.
      return { ...ended, hasMoved: step.kind === 'idle' && count > 0 };
    }

    if (moved === 'wait') {
      // An interrupted step opens no turn, so the next one looks at once at what came since.
      if (step.kind !== 'wait' && threadStep?.isInterrupted() === true) {
        return { nextAtMs: read.nowMs, hasMoved: count > 0 };
      }

      const nextAtMs =
        step.kind === 'wait' ? step.untilMs : pickIdleWakeAtMs(read.records, thread.idleWake);

      return { nextAtMs, hasMoved: count > 0 };
    }
  }

  // Steps may be left over, so the thread is due now.
  return { nextAtMs: ctx.atMs, hasMoved: true };
}

function buildStepRuntime(runtime: LoopRuntime, model: LoopModel | null): StepRuntime {
  return model === null
    ? { ...runtime, model: null }
    : {
        ...runtime,
        model,
        settings: { ...runtime.settings, contextWindow: model.contextWindow },
      };
}

// The newest message that joined the turn after its newest request started, or null.
function findJoinedMessageID(turn: readonly LoopRecord[]): string | null {
  const startIndex = turn.findLastIndex((record) => record.kind === 'request-started');

  const joined = turn
    .slice(startIndex + 1)
    .findLast((record) => record.kind === 'input' && !record.wake);

  return joined?.kind === 'input' && !joined.wake ? joined.messageID : null;
}

const NEW_MESSAGE_PAGE = 100;

// Pages the thread's messages past the turn's cursor for the newest one the turn can answer, in
// the thread's own order. The assistant's own replies sit past the cursor too, and count for none.
async function readNewestMessageID(
  ctx: WorkContext,
  thread: LoopThread,
  records: readonly LoopRecord[],
): Promise<string | null> {
  let after = findCursor(records);
  let newest: string | null = null;

  while (true) {
    const pageAfter = after;

    const page = await ctx.write((tx) => thread.read(tx.wired, pageAfter, NEW_MESSAGE_PAGE));

    if (page.kind === 'unavailable') {
      return newest;
    }

    const inputs = page.messages.filter(
      (message) => message.from !== 'assistant' && message.text !== null,
    );

    newest = inputs.at(-1)?.messageID ?? newest;

    const last = page.messages.at(-1);

    if (last === undefined || page.messages.length < NEW_MESSAGE_PAGE) {
      return newest;
    }

    after = last.messageID;
  }
}

interface JoinFacts {
  readonly isFresh: boolean;
  readonly isStuck: boolean;
}

// Reads what came since the turn opened, and returns whether it changes what the turn does next. A
// message for the next transcript changes nothing while the turn goes on.
function runJoiningUnread(
  run: StepRun,
  step: ThreadStep,
  turn: OpenTurn,
  facts: JoinFacts,
): Promise<boolean> {
  if (!facts.isFresh) {
    return runUnreadJoin(run, step, turn.turnID);
  }

  return facts.isStuck ? runFreshUnread(run, step) : Promise.resolve(false);
}

// What this process knows of the open turn, from the records when it meets the turn first.
function resolveKnownTurn(step: ThreadStep, threadID: string, turn: OpenTurn): KnownTurn {
  const known = step.knownTurns.get(threadID);

  if (known?.turnID === turn.turnID) {
    return known;
  }

  const met = pickKnownTurn(turn.turnID, turn.records);

  step.knownTurns.set(threadID, met);

  return met;
}

// How long until the next look at a turn that waits for a model: as long as it has waited so far,
// within the back-off and the polling interval.
function pickRecheckMs(
  records: readonly LoopRecord[],
  nowMs: number,
  settings: Pick<LoopSettings, 'backOffMs' | 'everyMs'>,
): number {
  const waitedMs = nowMs - (records.at(-1)?.atMs ?? nowMs);

  return Math.min(Math.max(waitedMs, settings.backOffMs), settings.everyMs);
}

async function endForRecheck(ctx: WorkContext, backOffMs: number): Promise<ThreadRoundEnd> {
  const nextAtMs = await readRecheckAtMs(ctx, backOffMs);

  return { nextAtMs, hasMoved: false };
}

function runStep(run: StepRun, step: Step): Promise<Moved> {
  return match(step)
    .returnType<Promise<Moved>>()
    .with({ kind: 'idle' }, () => runIdle(run))
    .with({ kind: 'wait' }, () => Promise.resolve<Moved>('wait'))
    .with({ kind: 'close-request' }, async (close) => {
      await run.ctx.write(async (tx) => {
        await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.requestEnded, {
          clear: {
            turnID: close.turnID,
            requestID: close.requestID,
            purpose: close.purpose,
            outcome: 'interrupted',
          },
          payload: { detail: 'the request had no recorded end when nixie restarted' },
        });

        await writeRequestVerdict(tx, run, {
          turnID: close.turnID,
          requestID: close.requestID,
          startedAtMs: close.startedAtMs,
          purpose: close.purpose,
          isAnswered: false,
          usage: null,
          source: null,
        });
      });

      return 'continue';
    })
    .with({ kind: 'end-call' }, (end) => runCutCall(run, end))
    .with({ kind: 'skip-call' }, (skip) => runSkippedCall(run, skip.turnID, skip.call, skip.reason))
    .with({ kind: 'call' }, (call) => runCall(run, call.turnID, call.call))
    .with({ kind: 'context' }, (context) => runContextRead(run, context.turnID))
    .with({ kind: 'heads-up' }, async (headsUp) => {
      await writeLoopEvent(run, LOOP_KINDS.headsUp, {
        clear: { turnID: headsUp.turnID, tokensLeft: headsUp.tokensLeft },
        payload: {
          text: renderHeadsUp(headsUp.tokensLeft, run.runtime.settings.compactionThreshold),
        },
      });

      return 'continue';
    })
    .with({ kind: 'compact' }, (compact) => runCompaction(run, compact.turnID))
    .with({ kind: 'renew' }, (renew) => runRenewal(run, renew.reason))
    .with({ kind: 'request' }, (request) => runTurnRequest(run, request.turnID, request.cutBy))
    .with({ kind: 'end-turn' }, async (end) => {
      await writeTurnEnd(run, end.turnID, end.end);

      return 'continue';
    })
    .exhaustive();
}

// With no turn open, a thread that has idled past its wait gets a wake first, and the next step
// reads the records again, so its inbox read opens the woken turn.
async function runIdle(run: StepRun): Promise<Moved> {
  const idleWake = run.thread.idleWake;
  const threadStep = run.thread.step;

  if (threadStep?.isInterrupted() === true) {
    return 'wait';
  }

  const runInbox = () =>
    threadStep === undefined ? runInboxRead(run) : runUnreadTurn(run, threadStep);

  if (idleWake === undefined) {
    return runInbox();
  }

  const isWoken = await run.ctx.write((tx) => writeIdleWake(tx, run.thread.threadID, idleWake));

  return isWoken ? 'continue' : runInbox();
}

async function runTurnRequest(run: StepRun, turnID: string, cutBy: string | null): Promise<Moved> {
  const known = run.thread.step?.knownTurns.get(run.thread.threadID);
  const unkept = pickUnkeptAnswer(known?.unkept ?? null, run.records);

  if (known !== undefined && unkept !== null) {
    known.unkept = null;

    await writeAnswer(run, turnID, unkept, true);

    return 'continue';
  }

  const request = await readModelRequest(run);
  const sent = await runModelRequest(run, turnID, request, { purpose: 'turn', cutBy });

  return match(sent)
    .returnType<Promise<Moved>>()
    .with({ kind: 'stopped' }, { kind: 'stale' }, () => Promise.resolve<Moved>('recheck'))
    .with({ kind: 'ended' }, () => Promise.resolve<Moved>('continue'))
    .with({ kind: 'answer' }, async (answer) => {
      await writeAnswer(run, turnID, answer, false);

      return 'continue';
    })
    .exhaustive();
}

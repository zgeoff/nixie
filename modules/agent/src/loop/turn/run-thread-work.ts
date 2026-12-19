import { match } from 'ts-pattern';
import type { Thread } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { renderHeadsUp } from '../render/render-heads-up.ts';
import { pickIdleWakeAtMs } from '../state/pick-idle-wake-at-ms.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import { writeIdleWake } from '../state/write-idle-wake.ts';
import type { LoopModel } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { findCursor } from './find-cursor.ts';
import { pickCurrentTranscript } from './pick-current-transcript.ts';
import { collectOpenTurn, pickStep } from './pick-step.ts';
import type { Step, TurnStop } from './pick-step.ts';
import { readModelRequest } from './read-model-request.ts';
import { readRecheckAtMs } from './read-recheck-at-ms.ts';
import { runCall, runCutCall } from './run-call.ts';
import { runCompaction } from './run-compaction.ts';
import { runContextRead } from './run-context-read.ts';
import { runInboxRead, runJoin } from './run-inbox-read.ts';
import { runModelRequest } from './run-model-request.ts';
import { runRenewal } from './run-renewal.ts';
import { sendUpdate } from './send-update.ts';
import type { LoopRuntime, Moved, StepRun, StepRuntime, WorkContext } from './types.ts';
import { writeAnswer } from './write-answer.ts';
import { writeLoopEvent } from './write-loop-event.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';
import { writeTurnEnd } from './write-turn-end.ts';

const MAX_STEPS_PER_ROUND = 100;

// The steps that send a request, or that the context window decides, wait for the thread's model.
const MODEL_STEPS: ReadonlySet<Step['kind']> = new Set(['request', 'compact', 'heads-up']);

// The steps before a request, where a new message may still join the turn.
const JOINED_STEPS: ReadonlySet<Step['kind']> = new Set(['request', 'context', 'heads-up', 'wait']);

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
  thread: Thread,
): Promise<ThreadRoundEnd> {
  const surface = runtime.tools(thread);

  for (let count = 0; count < MAX_STEPS_PER_ROUND && !ctx.signal.aborted; count += 1) {
    const read = await ctx.read(async (tx) => {
      const all = await readThreadRecords(tx, thread.threadID);

      return { records: pickCurrentTranscript(all), nowMs: tx.nowMs };
    });

    const model = collectOpenTurn(read.records) === null ? null : await runtime.modelFor(thread);
    const stepRuntime = buildStepRuntime(runtime, model);

    const facts = {
      settings: stepRuntime.settings,
      hasContext: runtime.context.length > 0,
      hasHeadsUp: thread.hasHeadsUp === true,
      keepsRetrying: thread.keepsRetrying === true,
      newMessageID: thread.inbox === undefined ? null : findNewInput(read.records),
      actsOnce: runtime.toolsFor !== undefined,
      ...(runtime.resultsKeptMs === undefined ? {} : { resultsKeptMs: runtime.resultsKeptMs }),
      requestLimit:
        thread.requestLimit === undefined
          ? stepRuntime.settings.maxRequestsPerTurn
          : thread.requestLimit,
      scopeID: thread.scopeID ?? null,
      nowMs: read.nowMs,
    };

    const first = pickStep(read.records, facts);

    // A message that came during the turn joins it, so the next request reads it. It waits for the
    // round's results, because a provider takes nothing between a call and its result.
    if (JOINED_STEPS.has(first.kind)) {
      const turn = collectOpenTurn(read.records);

      const hasJoined =
        turn === null ? false : await runJoin({ ctx, runtime, thread }, turn.turnID);

      if (hasJoined) {
        continue;
      }
    }

    // Only a wait in an open turn asks whether a message waits, so idle work reads nothing more.
    const step =
      first.kind === 'wait' && facts.keepsRetrying && model !== null && thread.inbox === undefined
        ? pickStep(read.records, {
            ...facts,
            newMessageID: await readNewestMessageID(ctx, thread, read.records),
          })
        : first;

    // A thread with no model may get one with no commit, even while its turn waits to retry. It looks
    // less often the longer it has waited, because each look is kept in the log.
    if (model === null && (step.kind === 'wait' || MODEL_STEPS.has(step.kind))) {
      const waitedMs = read.nowMs - (read.records.at(-1)?.atMs ?? read.nowMs);
      const delayMs = clamp(waitedMs, runtime.settings.backOffMs, runtime.settings.everyMs);

      return endForRecheck(ctx, delayMs);
    }

    const moved = await runStep(
      { ctx, runtime: stepRuntime, thread, surface, records: read.records },
      step,
    );

    if (moved === 'recheck') {
      const ended = await endForRecheck(ctx, runtime.settings.backOffMs);

      // A task's thread is unavailable right after the turn that ended the task.
      return { ...ended, hasMoved: step.kind === 'idle' && count > 0 };
    }

    if (moved === 'wait') {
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

// The newest message that joined the turn since its last request, which cuts a wait to retry.
function findNewInput(records: readonly LoopRecord[]): string | null {
  const last = records.findLast(
    (record) =>
      record.kind === 'request-started' ||
      record.kind === 'turn-ended' ||
      (record.kind === 'input' && !record.wake),
  );

  return last?.kind === 'input' && !last.wake ? last.messageID : null;
}

const NEW_MESSAGE_PAGE = 100;

// Pages the thread's messages past the turn's cursor for the newest one the turn can answer, in
// the thread's own order. The assistant's own replies sit past the cursor too, and count for none.
async function readNewestMessageID(
  ctx: WorkContext,
  thread: Thread,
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

function clamp(value: number, least: number, most: number): number {
  return Math.min(Math.max(value, least), most);
}

async function endForRecheck(ctx: WorkContext, delayMs: number): Promise<ThreadRoundEnd> {
  const nextAtMs = await readRecheckAtMs(ctx, delayMs);

  return { nextAtMs, hasMoved: false };
}

const SKIPPED_CALL_TEXTS: Readonly<Record<TurnStop, string>> = {
  interrupt: 'This call did not run: the owner interrupted the turn.',
  limit: 'This call did not run: the turn reached its limit.',
};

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
    .with({ kind: 'end-call' }, (end) => runCutCall(run, end.turnID, end.call))
    .with({ kind: 'skip-call' }, async (skip) => {
      await writeLoopEvent(run, LOOP_KINDS.callEnded, {
        clear: { turnID: skip.turnID, callID: skip.call.id, outcome: 'interrupted' },
        payload: { text: SKIPPED_CALL_TEXTS[skip.reason], isError: true },
      });

      sendUpdate(run.runtime, {
        kind: 'call-ended',
        threadID: run.thread.threadID,
        turnID: skip.turnID,
        name: skip.call.name,
        outcome: 'interrupted',
      });

      return 'continue';
    })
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

  if (idleWake === undefined) {
    return runInboxRead(run);
  }

  const isWoken = await run.ctx.write((tx) => writeIdleWake(tx, run.thread.threadID, idleWake));

  return isWoken ? 'continue' : runInboxRead(run);
}

async function runTurnRequest(run: StepRun, turnID: string, cutBy: string | null): Promise<Moved> {
  const request = await readModelRequest(run);
  const sent = await runModelRequest(run, turnID, request, { purpose: 'turn', cutBy });

  return match(sent)
    .returnType<Promise<Moved>>()
    .with({ kind: 'stopped' }, { kind: 'stale' }, () => Promise.resolve<Moved>('recheck'))
    .with({ kind: 'ended' }, () => Promise.resolve<Moved>('continue'))
    .with({ kind: 'answer' }, async (answer) => {
      await writeAnswer(run, turnID, answer);

      return 'continue';
    })
    .exhaustive();
}

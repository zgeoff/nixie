import type { Thread } from '@heynixie/agent';
import { match } from 'ts-pattern';
import { LOOP_KINDS, UNKNOWN_RESULT_TEXT } from '../constants.ts';
import { renderHeadsUp } from '../render/render-heads-up.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import { writeIdleWake } from '../state/write-idle-wake.ts';
import type { LoopModel } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { findCursor } from './find-cursor.ts';
import { collectOpenTurn, pickStep } from './pick-step.ts';
import type { Step, TurnStop } from './pick-step.ts';
import { readModelRequest } from './read-model-request.ts';
import { runCall } from './run-call.ts';
import { runCompaction } from './run-compaction.ts';
import { runContextRead } from './run-context-read.ts';
import { runInboxRead } from './run-inbox-read.ts';
import { runModelRequest } from './run-model-request.ts';
import { runRenewal } from './run-renewal.ts';
import { sendUpdate } from './send-update.ts';
import type { LoopRuntime, Moved, PassContext, StepRun, StepRuntime } from './types.ts';
import { writeAnswer } from './write-answer.ts';
import { writeLoopEvent } from './write-loop-event.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';
import { writeTurnEnd } from './write-turn-end.ts';

const MAX_STEPS_PER_PASS = 100;

// The steps that send a request, or that the context window decides, wait for the thread's model.
const MODEL_STEPS: ReadonlySet<Step['kind']> = new Set(['request', 'compact', 'heads-up']);

// Runs steps on one thread until it waits: for a new message, for a retry, or for the host to stop.
// Each step reads the records again, so it goes on from whatever the step before it committed.
export async function runThreadPass(
  ctx: PassContext,
  runtime: LoopRuntime,
  thread: Thread,
): Promise<void> {
  const surface = runtime.tools(thread);

  for (let count = 0; count < MAX_STEPS_PER_PASS && !ctx.signal.aborted; count += 1) {
    const read = await ctx.read(async (tx) => ({
      records: await readThreadRecords(tx, thread.threadID),
      nowMs: tx.nowMs,
    }));

    const model = collectOpenTurn(read.records) === null ? null : await runtime.modelFor(thread);
    const stepRuntime = buildStepRuntime(runtime, model);

    const facts = {
      settings: stepRuntime.settings,
      hasContext: runtime.context.length > 0,
      hasHeadsUp: thread.hasHeadsUp === true,
      keepsRetrying: thread.keepsRetrying === true,
      newMessageID: null,
      requestLimit:
        thread.requestLimit === undefined
          ? stepRuntime.settings.maxRequestsPerTurn
          : thread.requestLimit,
      scopeID: thread.scopeID ?? null,
      nowMs: read.nowMs,
    };

    const first = pickStep(read.records, facts);

    // Only a wait in an open turn asks whether a message waits, so an idle pass reads nothing more.
    const step =
      first.kind === 'wait' && facts.keepsRetrying && model !== null
        ? pickStep(read.records, {
            ...facts,
            newMessageID: await readNewestMessageID(ctx, thread, read.records),
          })
        : first;

    if (model === null && MODEL_STEPS.has(step.kind)) {
      return;
    }

    const moved = await runStep(
      { ctx, runtime: stepRuntime, thread, surface, records: read.records },
      step,
    );

    if (moved === 'wait') {
      return;
    }
  }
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

const NEW_MESSAGE_PAGE = 100;

// Pages the thread's messages past the turn's cursor for the newest one the turn can answer, in
// the thread's own order. The assistant's own replies sit past the cursor too, and count for none.
async function readNewestMessageID(
  ctx: PassContext,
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
    .with({ kind: 'end-call' }, async (end) => {
      await writeLoopEvent(run, LOOP_KINDS.callEnded, {
        clear: { turnID: end.turnID, callID: end.call.id, outcome: 'unknown' },
        payload: { text: UNKNOWN_RESULT_TEXT, isError: true },
      });

      sendUpdate(run.runtime, {
        kind: 'call-ended',
        threadID: run.thread.threadID,
        turnID: end.turnID,
        name: end.call.name,
        outcome: 'unknown',
      });

      return 'continue';
    })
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
    .with({ kind: 'stopped' }, { kind: 'stale' }, () => Promise.resolve<Moved>('wait'))
    .with({ kind: 'ended' }, () => Promise.resolve<Moved>('continue'))
    .with({ kind: 'answer' }, async (answer) => {
      await writeAnswer(run, turnID, answer);

      return 'continue';
    })
    .exhaustive();
}

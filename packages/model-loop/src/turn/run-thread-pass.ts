import type { WorkContext } from '@heynixie/core';
import { match } from 'ts-pattern';
import { writeClearedThread } from '../clear/write-cleared-thread.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { Thread } from '../types.ts';
import { pickStep } from './pick-step.ts';
import type { Step } from './pick-step.ts';
import { readModelRequest } from './read-model-request.ts';
import { UNKNOWN_RESULT_TEXT } from './render-call-result.ts';
import { runCall } from './run-call.ts';
import { runCompaction } from './run-compaction.ts';
import { runContextRead } from './run-context-read.ts';
import { runInboxRead } from './run-inbox-read.ts';
import { runModelRequest } from './run-model-request.ts';
import { runRenewal } from './run-renewal.ts';
import { sendUpdate } from './send-update.ts';
import type { LoopRuntime, Moved, StepRun } from './types.ts';
import { writeAnswer } from './write-answer.ts';
import { writeLoopEvent } from './write-loop-event.ts';
import { writeTurnEnd } from './write-turn-end.ts';

const MAX_STEPS_PER_PASS = 100;

// Runs steps on one thread until it waits: for a new message, for a retry, or for core to stop.
// Each step reads the records again, so it goes on from whatever the step before it committed.
export async function runThreadPass(
  ctx: WorkContext,
  runtime: LoopRuntime,
  thread: Thread,
): Promise<void> {
  for (let count = 0; count < MAX_STEPS_PER_PASS && !ctx.signal.aborted; count += 1) {
    // Clearing first means no request goes out with words from before a forget.
    const records = ctx.transaction((tx) => {
      writeClearedThread(tx, thread.threadID);

      return readThreadRecords(tx, thread.threadID);
    });

    const step = pickStep(records, {
      settings: runtime.settings,
      hasContext: runtime.context.length > 0,
      nowMs: ctx.clock.now(),
    });

    const moved = await runStep({ ctx, runtime, thread, records }, step);

    if (moved === 'wait') {
      return;
    }
  }
}

function runStep(run: StepRun, step: Step): Promise<Moved> {
  return match(step)
    .returnType<Promise<Moved>>()
    .with({ kind: 'idle' }, () => runInboxRead(run))
    .with({ kind: 'wait' }, () => Promise.resolve<Moved>('wait'))
    .with({ kind: 'close-request' }, (close) => {
      writeLoopEvent(run, LOOP_KINDS.requestEnded, {
        open: {
          turnID: close.turnID,
          requestID: close.requestID,
          purpose: close.purpose,
          outcome: 'interrupted',
        },
        payload: { detail: 'the request had no recorded end when nixie restarted' },
      });

      return Promise.resolve('continue');
    })
    .with({ kind: 'end-call' }, (end) => {
      writeLoopEvent(run, LOOP_KINDS.callEnded, {
        open: { turnID: end.turnID, callID: end.call.id, outcome: 'unknown' },
        payload: { text: UNKNOWN_RESULT_TEXT, isError: true },
      });

      return Promise.resolve('continue');
    })
    .with({ kind: 'skip-call' }, (skip) => {
      writeLoopEvent(run, LOOP_KINDS.callEnded, {
        open: { turnID: skip.turnID, callID: skip.call.id, outcome: 'interrupted' },
        payload: { text: 'This call did not run: the owner interrupted the turn.', isError: true },
      });

      sendUpdate(run.runtime, {
        kind: 'call-ended',
        threadID: run.thread.threadID,
        turnID: skip.turnID,
        name: skip.call.name,
        outcome: 'interrupted',
      });

      return Promise.resolve('continue');
    })
    .with({ kind: 'call' }, (call) => runCall(run, call.turnID, call.call))
    .with({ kind: 'context' }, (context) => runContextRead(run, context.turnID))
    .with({ kind: 'compact' }, (compact) => runCompaction(run, compact.turnID))
    .with({ kind: 'renew' }, () => runRenewal(run))
    .with({ kind: 'request' }, (request) => runTurnRequest(run, request.turnID))
    .with({ kind: 'end-turn' }, (end) => {
      writeTurnEnd(run, end.turnID, end.end);

      return Promise.resolve('continue');
    })
    .exhaustive();
}

async function runTurnRequest(run: StepRun, turnID: string): Promise<Moved> {
  const sent = await runModelRequest(run, turnID, 'turn', readModelRequest(run));

  return match(sent)
    .returnType<Moved>()
    .with({ kind: 'stopped' }, () => 'wait')
    .with({ kind: 'ended' }, () => 'continue')
    .with({ kind: 'answer' }, (answer) => {
      writeAnswer(run, turnID, answer.requestID, answer.event);

      return 'continue';
    })
    .exhaustive();
}

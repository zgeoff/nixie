import type { ReadTx } from '@heynixie/kernel';
import { StepOverError } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { LOOP_KINDS } from '../constants.ts';
import { readIsInterrupted } from '../state/read-is-interrupted.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './collect-answer-text.ts';
import { pickCurrentTranscript } from './pick-current-transcript.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import { pickUnkeptAnswer } from './pick-unkept-answer.ts';
import { sendTurnRestarted } from './send-turn-restarted.ts';
import { sendUpdate } from './send-update.ts';
import type { AnsweredRequest, StepRun } from './types.ts';
import { writeModelMessage } from './write-model-message.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

// The answer, its reply and the turn's end commit together, so a kill can neither lose the reply nor
// deliver it twice. After a rollback the request's end is recorded with its usage, so a repeat counts it
// no more. A repeat that no longer fits is dropped.
export async function writeAnswer(
  run: StepRun,
  turnID: string,
  answer: AnsweredRequest,
  isRepeat: boolean,
): Promise<void> {
  const requestID = answer.requestID;
  const event = answer.event;
  const threadID = run.thread.threadID;
  const text = collectAnswerText(event.message);
  const isFinal = event.stop !== 'tool_uses';

  const keeping = run.ctx.write(async (tx) => {
    const interrupted = await readIsInterrupted(tx, threadID, turnID);

    if (interrupted) {
      if (!isRepeat) {
        await appendLoopEvent(tx, threadID, LOOP_KINDS.requestEnded, {
          clear: {
            turnID,
            requestID,
            purpose: 'turn',
            outcome: 'interrupted',
            cutBy: 'user',
            ...(event.usage === undefined ? {} : { usage: { ...event.usage } }),
          },
          payload: { detail: 'interrupted' },
        });

        await writeRequestVerdict(tx, run, {
          turnID,
          requestID,
          startedAtMs: answer.startedAtMs,
          startedSeq: answer.startedSeq,
          sentTo: answer.sentTo,
          purpose: 'turn',
          error: null,
          cutBy: 'user',
          usage: event.usage ?? null,
          isFree: false,
        });
      }

      return false;
    }

    if (isRepeat) {
      const isStale = await readIsStale(tx, run, answer);

      if (isStale) {
        return false;
      }
    }

    const ended = {
      turnID,
      requestID,
      startedAtMs: answer.startedAtMs,
      startedSeq: answer.startedSeq,
      sentTo: answer.sentTo,
      purpose: 'turn',
      error: null,
      usage: event.usage ?? null,
      isFree: false,
    } as const;

    const reservation = answer.reservation;

    invariant(reservation !== null, 'only a turn request can write an answer');

    const opening = run.allRecords.find(
      (record) => record.kind === 'input' && record.turnID === turnID,
    );

    const audienceMembershipIDs =
      opening?.kind === 'input' ? opening.audienceMembershipIDs : undefined;

    const messageID =
      text === ''
        ? null
        : await run.thread.say(tx.wired, {
            key: requestID,
            text,
            isFinal,
            reservation,
            model: answer.sentTo.model,
            ...(audienceMembershipIDs === undefined ? {} : { audienceMembershipIDs }),
          });

    const reply = messageID === null ? null : { type: 'threads.message', id: messageID };

    await writeModelMessage(tx, threadID, {
      turnID,
      requestID,
      event,
      reply,
      isRepeat,
      live: run.runtime.liveToolResults,
    });

    if (!isRepeat) {
      await writeRequestVerdict(tx, run, ended);
    }

    if (isFinal) {
      await appendLoopEvent(tx, threadID, LOOP_KINDS.turnEnded, {
        clear: { turnID, outcome: 'finished' },
        payload: {},
      });

      await run.thread.turnEnded?.(tx.wired, {
        turnID,
        outcome: 'finished',
        ...pickOpenedScope(run.records, turnID),
      });
    }

    return true;
  });

  let isKept = false;

  try {
    isKept = await keeping;
  } catch (error) {
    // The thread's step is over, so nothing more of it is kept, the request's end included.
    if (error instanceof StepOverError) {
      throw error;
    }

    const known = run.thread.step.knownTurns.get(threadID);

    if (known !== undefined) {
      known.unkept = answer;
    }

    await writeUnkeptAnswer(run, { turnID, answer, error, isRepeat });

    throw error;
  }

  if (!isKept && !isRepeat) {
    sendTurnRestarted(run, turnID);
  }

  if (isKept && isFinal) {
    sendUpdate(run.runtime, { kind: 'turn-ended', threadID, turnID, outcome: 'finished' });
  }
}

// An interrupt or new input can make a held answer stale.
async function readIsStale(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  answer: AnsweredRequest,
): Promise<boolean> {
  const stored = await readThreadRecords(tx, run.thread.threadID, run.allRecords);

  const records = pickCurrentTranscript(stored);

  return run.thread.step.isInterrupted() || pickUnkeptAnswer(answer, records) === null;
}

interface UnkeptAnswer {
  readonly turnID: string;
  readonly answer: AnsweredRequest;
  readonly error: unknown;
  readonly isRepeat: boolean;
}

// The failure waits out the retry delay, so a receiver that keeps refusing isn't asked at once.
async function writeUnkeptAnswer(run: StepRun, unkept: UnkeptAnswer): Promise<void> {
  await run.ctx.write(async (tx) => {
    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.requestEnded, {
      clear: {
        turnID: unkept.turnID,
        requestID: unkept.answer.requestID,
        purpose: 'turn',
        outcome: 'failed',
        error: 'unknown',
        ...(unkept.isRepeat || unkept.answer.event.usage === undefined
          ? {}
          : { usage: { ...unkept.answer.event.usage } }),
      },
      payload: {
        detail: `the answer was not kept: ${unkept.error instanceof Error ? unkept.error.message : String(unkept.error)}`,
      },
    });

    if (unkept.isRepeat) {
      return;
    }

    await writeRequestVerdict(tx, run, {
      turnID: unkept.turnID,
      requestID: unkept.answer.requestID,
      startedAtMs: unkept.answer.startedAtMs,
      startedSeq: unkept.answer.startedSeq,
      sentTo: unkept.answer.sentTo,
      purpose: 'turn',
      error: 'unknown',
      usage: unkept.answer.event.usage ?? null,
      isFree: false,
    });
  });
}

import type { JsonObject, ReadTx } from '@heynixie/kernel';
import { StepOverError } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type { AnswerMessage, ModelUsage } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { ToolUseRef } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './collect-answer-text.ts';
import { pickCurrentTranscript } from './pick-current-transcript.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import { pickUnkeptAnswer } from './pick-unkept-answer.ts';
import { probeRequestLost } from './probe-request-lost.ts';
import type { AnswerEvent } from './run-model-request.ts';
import { sendTurnRestarted } from './send-turn-restarted.ts';
import { sendUpdate } from './send-update.ts';
import { toJsonObject } from './to-json-object.ts';
import type { AnsweredRequest, StepRun } from './types.ts';
import { writeForgottenAnswer } from './write-forgotten-answer.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

// The answer, its reply and the turn's end commit together, so a kill can neither lose the reply nor
// deliver it twice. After a rollback the request's end is recorded with its usage, so a repeat counts it
// no more. A repeat that no longer fits is dropped, and so is an answer about something forgotten.
export async function writeAnswer(
  run: StepRun,
  turnID: string,
  answer: AnsweredRequest,
  isRepeat: boolean,
): Promise<void> {
  const requestID = answer.requestID;
  const event = answer.event;
  const threadID = run.thread.threadID;
  const toolUses = event.stop === 'tool_uses' ? collectToolUses(event) : [];
  const inputs = collectToolUseInputs(event);
  const text = collectAnswerText(event.message);
  const isFinal = event.stop !== 'tool_uses';

  const keeping = run.ctx.write(async (tx) => {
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

    const isLost = await probeRequestLost(tx, run, answer.sentIDs);

    if (isLost) {
      await writeForgottenAnswer(tx, run, ended);

      return false;
    }

    const reservation = answer.reservation;

    invariant(reservation !== null, 'only a turn request can write an answer');

    const messageID =
      text === ''
        ? null
        : await run.thread.say(tx.wired, { key: requestID, text, isFinal, reservation });

    const reply = messageID === null ? null : { type: 'threads.message', id: messageID };

    await appendLoopEvent(tx, threadID, LOOP_KINDS.message, {
      clear: {
        turnID,
        requestID,
        stop: event.stop,
        toolUses: toolUses.map((ref) => ({ id: ref.id, name: ref.name })),
        ...(reply === null ? {} : { reply }),
        ...(event.usage === undefined
          ? {}
          : {
              contextTokens: toContextTokens(event.usage),
              ...(isRepeat ? {} : { usage: { ...event.usage } }),
            }),
      },
      payload: { message: toJsonObject(buildMessageWithoutInputs(event)) },
      copies: reply === null ? [] : [reply],
    });

    for (const [toolUseID, input] of inputs) {
      await appendLoopEvent(tx, threadID, LOOP_KINDS.toolUseInput, {
        clear: { turnID, toolUseID },
        copies: [],
        payload: { input },
      });
    }

    if (!isRepeat) {
      await writeRequestVerdict(tx, run, ended);
    }

    if (isFinal) {
      await appendLoopEvent(tx, threadID, LOOP_KINDS.turnEnded, {
        clear: { turnID, outcome: 'finished' },
        copies: [],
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

function collectToolUses(event: AnswerEvent): ToolUseRef[] {
  return event.message.content.flatMap((block) =>
    block.type === 'tool-use' ? [{ id: block.id, name: block.name }] : [],
  );
}

// Each tool use's input is its own record, so the owner's transcript shows it beside the use.
function collectToolUseInputs(event: AnswerEvent): Map<string, JsonObject> {
  return new Map(
    event.message.content.flatMap((block) =>
      block.type === 'tool-use' ? [[block.id, block.input] as const] : [],
    ),
  );
}

// Whether a held answer no longer fits what the thread holds now: the user interrupted, something came
// that the model has yet to read, or something its request held was forgotten since.
async function readIsStale(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  answer: AnsweredRequest,
): Promise<boolean> {
  const stored = await readThreadRecords(tx, run.thread.threadID, run.allRecords);

  const records = pickCurrentTranscript(stored);

  const isLost = await probeRequestLost(tx, run, answer.sentIDs);

  return isLost || run.thread.step.isInterrupted() || pickUnkeptAnswer(answer, records) === null;
}

// Every token the request read, and the answer's, which the next request reads too.
function toContextTokens(usage: ModelUsage): number {
  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens + usage.outputTokens;
}

function buildMessageWithoutInputs(event: AnswerEvent): AnswerMessage {
  return {
    ...event.message,
    content: event.message.content.map((block) =>
      block.type === 'tool-use' ? { ...block, input: {} } : block,
    ),
  };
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
      copies: [],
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

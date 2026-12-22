import type { JsonObject, ReadTx } from '@heynixie/kernel';
import { StepOverError } from '@heynixie/threads';
import type { AnswerMessage, ModelUsage } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { CallRef } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './build-model-request.ts';
import { pickCurrentTranscript } from './pick-current-transcript.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import { pickUnkeptAnswer } from './pick-unkept-answer.ts';
import type { AnswerEvent } from './run-model-request.ts';
import { sendUpdate } from './send-update.ts';
import { toJsonObject } from './to-json-object.ts';
import type { AnsweredRequest, StepRun } from './types.ts';
import { writeReply } from './write-reply.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

// The answer, its reply and the turn's end commit together, so a kill can neither lose the reply
// nor deliver it twice. A rollback still hands the thread the request's end, with its usage, so a
// repeat counts it no more. A repeat that no longer fits what the thread holds is dropped.
export async function writeAnswer(
  run: StepRun,
  turnID: string,
  answer: AnsweredRequest,
  isRepeat: boolean,
): Promise<void> {
  const requestID = answer.requestID;
  const event = answer.event;
  const threadID = run.thread.threadID;
  const calls = event.stop === 'calls' ? collectCalls(event) : [];
  const inputs = collectCallInputs(event);
  const text = collectAnswerText(event.message);
  const isFinal = event.stop !== 'calls';

  const keeping = run.ctx.write(async (tx) => {
    if (isRepeat) {
      const isStale = await readIsStale(tx, run, answer);

      if (isStale) {
        return false;
      }
    }

    const receipt =
      text === ''
        ? null
        : await writeReply(tx, run.thread, { key: requestID, text, final: isFinal });

    const reply = receipt === null ? null : { type: run.thread.receiptType, id: receipt };

    await appendLoopEvent(tx, threadID, LOOP_KINDS.message, {
      clear: {
        turnID,
        requestID,
        stop: event.stop,
        calls: calls.map((call) => ({ id: call.id, name: call.name })),
        ...(reply === null ? {} : { reply }),
        ...(event.usage === undefined
          ? {}
          : {
              contextTokens: toContextTokens(event.usage),
              ...(isRepeat ? {} : { usage: { ...event.usage } }),
            }),
      },
      payload: { message: toJsonObject(buildMessageWithoutInputs(event)) },
      references: reply === null ? [] : [{ role: 'copies', target: reply }],
    });

    for (const [callID, input] of inputs) {
      await appendLoopEvent(tx, threadID, LOOP_KINDS.callInput, {
        clear: { turnID, callID },
        payload: { input },
      });
    }

    if (!isRepeat) {
      await writeRequestVerdict(tx, run, {
        turnID,
        requestID,
        startedAtMs: answer.startedAtMs,
        purpose: 'turn',
        isAnswered: true,
        usage: event.usage ?? null,
        source: event.message.source,
      });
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

    const known = run.thread.step?.knownTurns.get(threadID);

    if (known !== undefined) {
      known.unkept = answer;
    }

    await writeUnkeptAnswer(run, { turnID, answer, error, isRepeat });

    throw error;
  }

  if (isKept && isFinal) {
    sendUpdate(run.runtime, { kind: 'turn-ended', threadID, turnID, outcome: 'finished' });
  }
}

function collectCalls(event: AnswerEvent): CallRef[] {
  return event.message.content.flatMap((block) =>
    block.type === 'call' ? [{ id: block.id, name: block.name }] : [],
  );
}

// Each call's input is its own record, so the owner's transcript shows it beside the call.
function collectCallInputs(event: AnswerEvent): Map<string, JsonObject> {
  return new Map(
    event.message.content.flatMap((block) =>
      block.type === 'call' ? [[block.id, block.input] as const] : [],
    ),
  );
}

// Whether a held answer no longer fits what the thread holds now: the user interrupted, something came
// that the model has yet to read, or a record was erased since the step read them.
async function readIsStale(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  answer: AnsweredRequest,
): Promise<boolean> {
  const stored = await readThreadRecords(tx, run.thread.threadID);

  const records = pickCurrentTranscript(stored);

  const erased = new Set(run.records.flatMap((record) => (record.erased ? [record.eventID] : [])));

  return (
    run.thread.step?.isInterrupted() === true ||
    pickUnkeptAnswer(answer, records) === null ||
    records.some((record) => record.erased && !erased.has(record.eventID))
  );
}

// Every token the request read, and the answer's, which the next request reads too.
function toContextTokens(usage: ModelUsage): number {
  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens + usage.outputTokens;
}

function buildMessageWithoutInputs(event: AnswerEvent): AnswerMessage {
  return {
    ...event.message,
    content: event.message.content.map((block) =>
      block.type === 'call' ? { ...block, input: {} } : block,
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
      purpose: 'turn',
      isAnswered: false,
      usage: unkept.answer.event.usage ?? null,
      source: unkept.answer.event.message.source,
    });
  });
}

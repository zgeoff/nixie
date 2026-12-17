import type { JsonObject } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import type { CallRef } from '../state/types.ts';
import type { AnswerMessage, ModelUsage } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectAnswerText } from './build-model-request.ts';
import type { AnswerEvent } from './run-model-request.ts';
import { sendUpdate } from './send-update.ts';
import { toJsonObject } from './to-json-object.ts';
import type { StepRun } from './types.ts';
import { writeReply } from './write-reply.ts';

// The answer, its reply and the turn's end commit together, so a kill can neither lose the reply
// nor deliver it twice. Progress text beside a call reaches the owner too, as v1 kept it.
export function writeAnswer(
  run: StepRun,
  turnID: string,
  requestID: string,
  event: AnswerEvent,
): void {
  const threadID = run.thread.threadID;
  const calls = event.stop === 'calls' ? collectCalls(event) : [];
  const inputs = collectCallInputs(event);
  const text = collectAnswerText(event.message);
  const isFinal = event.stop !== 'calls';

  run.ctx.transaction((tx) => {
    const receipt =
      text === '' ? null : writeReply(tx, run.thread, { key: requestID, text, final: isFinal });

    const reply = receipt === null ? null : { type: run.thread.receiptType, id: receipt };

    appendLoopEvent(tx, threadID, LOOP_KINDS.message, {
      open: {
        turnID,
        requestID,
        stop: event.stop,
        calls: calls.map((call) => ({ id: call.id, name: call.name })),
        ...(reply === null ? {} : { reply }),
        ...(event.usage === undefined
          ? {}
          : { contextTokens: toContextTokens(event.usage), usage: { ...event.usage } }),
      },
      payload: { message: toJsonObject(buildMessageWithoutInputs(event)) },
      references: reply === null ? [] : [{ role: 'copies', target: reply }],
    });

    for (const [callID, input] of inputs) {
      appendLoopEvent(tx, threadID, LOOP_KINDS.callInput, {
        open: { turnID, callID },
        payload: { input },
      });
    }

    if (isFinal) {
      appendLoopEvent(tx, threadID, LOOP_KINDS.turnEnded, {
        open: { turnID, outcome: 'finished' },
        payload: {},
      });

      run.thread.turnEnded?.(tx, { turnID, outcome: 'finished' });
    }
  });

  if (isFinal) {
    sendUpdate(run.runtime, { kind: 'turn-ended', threadID, turnID, outcome: 'finished' });
  }
}

function collectCalls(event: AnswerEvent): CallRef[] {
  return event.message.content.flatMap((block) =>
    block.type === 'call' ? [{ id: block.id, name: block.name }] : [],
  );
}

// Each call's input is its own record, so forgetting what a call made can erase what the model
// wrote into the call and leave the rest of the answer.
function collectCallInputs(event: AnswerEvent): Map<string, JsonObject> {
  return new Map(
    event.message.content.flatMap((block) =>
      block.type === 'call' ? [[block.id, block.input] as const] : [],
    ),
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

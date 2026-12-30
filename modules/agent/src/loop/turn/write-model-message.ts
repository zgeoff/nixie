import type { WriteTx } from '@heynixie/kernel';
import type { AnswerMessage, ModelUsage } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { ToolUseRef } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import type { AnswerEvent } from './run-model-request.ts';
import { toJsonObject } from './to-json-object.ts';
import type { StepRun } from './types.ts';

interface ModelAnswer {
  readonly turnID: string;
  readonly requestID: string;
  readonly event: AnswerEvent;
  readonly reply: { readonly type: string; readonly id: string } | null;
  readonly isRepeat: boolean;
  readonly live?: StepRun['runtime']['liveToolResults'];
}

export async function writeModelMessage(
  tx: WriteTx<LoopScope>,
  threadID: string,
  answer: ModelAnswer,
): Promise<void> {
  const event = answer.event;
  const toolUses = event.stop === 'tool_uses' ? collectToolUses(event) : [];

  await appendLoopEvent(tx, threadID, LOOP_KINDS.message, {
    clear: {
      turnID: answer.turnID,
      requestID: answer.requestID,
      stop: event.stop,
      ...(event.stop === 'output_cap' && event.maxTokens !== undefined
        ? { maxTokens: event.maxTokens }
        : {}),
      toolUses: toolUses.map((ref) => ({ id: ref.id, name: ref.name })),
      ...(answer.reply === null ? {} : { reply: answer.reply }),
      ...(event.usage === undefined
        ? {}
        : {
            contextTokens: toContextTokens(event.usage),
            ...(answer.isRepeat ? {} : { usage: { ...event.usage } }),
          }),
    },
    payload: { message: toJsonObject(buildMessageWithoutInputs(event)) },
  });

  for (const block of event.message.content) {
    if (block.type !== 'tool-use') {
      continue;
    }

    const live = answer.live;

    const input =
      live === undefined ? block.input : live.keepInput(block.name, block.input, tx.newID);

    if (input !== null) {
      await appendLoopEvent(tx, threadID, LOOP_KINDS.toolUseInput, {
        clear: { turnID: answer.turnID, toolUseID: block.id },
        payload: { input },
      });
    }
  }
}

function collectToolUses(event: AnswerEvent): ToolUseRef[] {
  return event.message.content.flatMap((block) =>
    block.type === 'tool-use' ? [{ id: block.id, name: block.name }] : [],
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
      block.type === 'tool-use' ? { ...block, input: {} } : block,
    ),
  };
}

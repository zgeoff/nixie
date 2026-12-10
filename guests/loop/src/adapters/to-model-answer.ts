import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { AnswerBlock, ModelAnswer, ModelCallUsage, Stop } from '@heynixie/wire/loop';
import { jsonObjectSchema } from '@heynixie/wire/loop';
import type { ErrorResponse } from './pick-failure-kind';
import { pickFailureKind } from './pick-failure-kind';

export interface AnswerFacts {
  // the frame's model, which the answer's source names
  readonly model: string;
  readonly isAborted: boolean;

  // whether the model API began its stream, so the usage holds what it reported
  readonly hasStarted: boolean;
  readonly errorResponse: ErrorResponse | null;
}

// The source holds the package's own names for the provider and the API, because the package sends
// a reasoning block back only when they match. A call that the output cap or a refusal cut can hold
// part of its input, so those answers hold no call.
export function toModelAnswer(message: AssistantMessage, facts: AnswerFacts): ModelAnswer {
  const usage = toUsage(message.usage);
  const detail = message.errorMessage ?? '';
  const failedUsage = facts.hasStarted ? { usage } : {};

  if (facts.isAborted) {
    return { type: 'failed', error: 'aborted', detail, ...failedUsage };
  }

  const stop = pickStop(message);

  if (stop === null) {
    return {
      type: 'failed',
      error: pickFailureKind(facts.errorResponse, detail),
      detail,
      ...failedUsage,
    };
  }

  const keepsCalls = stop !== 'output_cap' && stop !== 'refusal';

  return {
    type: 'answer',
    message: {
      role: 'assistant',
      content: message.content.flatMap((block) => toAnswerBlocks(block, keepsCalls)),
      source: { provider: message.provider, api: message.api, model: facts.model },
    },
    stop,
    usage,
  };
}

// The package counts the 1-hour cache writes inside all cache writes, and the reasoning tokens
// inside the output tokens, as the frame does.
function toUsage(usage: AssistantMessage['usage']): ModelCallUsage {
  const longWrites = usage.cacheWrite1h ?? 0;

  return {
    uncachedInputTokens: usage.input,
    cacheReadTokens: usage.cacheRead,
    cacheWrite5mTokens: usage.cacheWrite - longWrites,
    cacheWrite1hTokens: longWrites,
    outputTokens: usage.output,
    ...(usage.reasoning === undefined ? {} : { reasoningTokens: usage.reasoning }),
  };
}

// The model APIs' own stop reasons for a refusal: the package maps each to an error, and keeps the
// API's reason beside it.
const refusalReasons = new Set(['refusal', 'incomplete.content_filter']);

function pickStop(message: AssistantMessage): Stop | null {
  if (message.rawStopReason !== undefined && refusalReasons.has(message.rawStopReason)) {
    return 'refusal';
  }

  if (message.stopReason === 'length') {
    return 'output_cap';
  }

  if (message.stopReason === 'toolUse') {
    return 'calls';
  }

  return message.stopReason === 'stop' ? 'end' : null;
}

function toAnswerBlocks(
  block: AssistantMessage['content'][number],
  keepsCalls: boolean,
): AnswerBlock[] {
  if (block.type === 'text') {
    return [
      {
        type: 'text',
        text: block.text,
        ...(block.textSignature === undefined ? {} : { signature: block.textSignature }),
      },
    ];
  }

  if (block.type === 'thinking') {
    return [
      {
        type: 'reasoning',
        text: block.thinking,
        ...(block.thinkingSignature === undefined ? {} : { signature: block.thinkingSignature }),
        ...(block.redacted === true ? { isRedacted: true as const } : {}),
      },
    ];
  }

  if (!keepsCalls) {
    return [];
  }

  return [
    {
      type: 'call',
      id: block.id,
      name: block.name,
      input: jsonObjectSchema.parse(block.arguments),
      ...(block.thoughtSignature === undefined ? {} : { signature: block.thoughtSignature }),
    },
  ];
}

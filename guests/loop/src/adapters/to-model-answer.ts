import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { AnswerBlock, ModelAnswer, ModelCallUsage, Stop } from '@heynixie/wire/loop';
import { jsonObjectSchema } from '@heynixie/wire/loop';
import { pickFailureKind } from './pick-failure-kind';
import type { APIError, StreamEvent } from './types';

export interface AnswerFacts {
  // the frame's model, which the answer's source names
  readonly model: string;
  readonly isAborted: boolean;

  // what the raw events of the stream said, in the order they came
  readonly events: readonly StreamEvent[];
  readonly errorResponse: APIError | null;
}

// The source holds the package's own names, because the package sends reasoning back only when they
// match. A call that the output cap or a refusal cut can hold part of its input, so those answers
// hold none. Usage goes out only as the API reported it, since the package counts the rest as 0.
export function toModelAnswer(message: AssistantMessage, facts: AnswerFacts): ModelAnswer {
  const usage = toUsage(message.usage);
  const detail = message.errorMessage ?? '';
  const failure = facts.events.findLast((event) => event.kind === 'failed');
  const reportedUsage = failure?.usage ?? (hasEvent(facts.events, 'usage') ? usage : null);
  const failedUsage = reportedUsage === null ? {} : { usage: reportedUsage };

  if (facts.isAborted) {
    return { type: 'failed', error: 'aborted', detail, ...failedUsage };
  }

  const stop = pickStop(message, hasEvent(facts.events, 'refusal'));

  if (stop === null) {
    const error = facts.errorResponse ??
      failure?.error ?? { status: null, code: null, message: detail };

    return { type: 'failed', error: pickFailureKind(error), detail, ...failedUsage };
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
    ...(hasEvent(facts.events, 'usage') ? { usage } : {}),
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

function hasEvent(events: readonly StreamEvent[], kind: StreamEvent['kind']): boolean {
  return events.some((event) => event.kind === kind);
}

// The model APIs' own stop reasons for a refusal: the package maps each to an error, and keeps the
// API's reason beside it.
const refusalReasons = new Set(['refusal', 'incomplete.content_filter']);

// A Responses refusal is a part of a completed message, which the package gives as text with the
// stop reason of any other end, so the stream's own events say whether the model refused.
function pickStop(message: AssistantMessage, isRefused: boolean): Stop | null {
  if (message.rawStopReason !== undefined && refusalReasons.has(message.rawStopReason)) {
    return 'refusal';
  }

  if (message.stopReason === 'error' || message.stopReason === 'aborted') {
    return null;
  }

  if (isRefused) {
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

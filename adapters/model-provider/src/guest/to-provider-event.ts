import type { AssistantMessage } from '@earendil-works/pi-ai';
import { isJsonObject } from '../protocol/is-json-object.ts';
import type { APIError, AnswerBlock, ModelEvent, ModelUsage, Stop } from '../types.ts';
import { pickFailureKind } from './pick-failure-kind.ts';
import type { StreamEvent } from './types.ts';

export interface AnswerFacts {
  // the profile's model, which the answer's source names
  readonly model: string;
  readonly isAborted: boolean;

  // what the raw events of the stream said, in the order they came
  readonly events: readonly StreamEvent[];
  readonly errorResponse: APIError | null;
}

// The source holds the package's own names, because the package sends reasoning back only when they
// match. A tool use that the output cap or a refusal cut can hold part of its input, so those answers
// hold none. Usage goes out only as the API reported it, since the package counts the rest as 0.
export function toProviderEvent(message: AssistantMessage, facts: AnswerFacts): ModelEvent {
  const usage = toUsage(message.usage);
  const detail = message.errorMessage ?? '';
  const failure = facts.events.findLast((event) => event.kind === 'failed');
  const reportedUsage = failure?.usage ?? (hasEvent(facts.events, 'usage') ? usage : null);
  const failedUsage = reportedUsage === null ? {} : { usage: reportedUsage };

  if (facts.isAborted) {
    return { kind: 'failed', error: 'unknown', detail: 'the request was stopped', ...failedUsage };
  }

  const stop = pickStop(message, hasEvent(facts.events, 'refusal'));

  if (stop === null) {
    const error = facts.errorResponse ??
      failure?.error ?? { status: null, code: null, message: detail };

    return { kind: 'failed', error: pickFailureKind(error), detail, ...failedUsage };
  }

  const keepsToolUses = stop !== 'output_cap' && stop !== 'refusal';
  const content: AnswerBlock[] = [];

  for (const block of message.content) {
    const answer = toAnswerBlock(block, keepsToolUses);

    if (answer === 'malformed') {
      return {
        kind: 'failed',
        error: 'unknown',
        detail: 'the model sent a call whose input is not a JSON object',
        ...failedUsage,
      };
    }

    if (answer !== null) {
      content.push(answer);
    }
  }

  return {
    kind: 'answer',
    message: {
      role: 'assistant',
      content,
      source: { provider: message.provider, api: message.api, model: facts.model },
    },
    stop,
    ...(hasEvent(facts.events, 'usage') ? { usage } : {}),
  };
}

// The package counts the 1-hour cache writes inside all cache writes, and the reasoning tokens
// inside the output tokens.
function toUsage(usage: AssistantMessage['usage']): ModelUsage {
  return {
    inputTokens: usage.input,
    cacheReadTokens: usage.cacheRead,
    cacheWriteTokens: usage.cacheWrite,
    outputTokens: usage.output,
  };
}

function hasEvent(events: readonly StreamEvent[], kind: StreamEvent['kind']): boolean {
  return events.some((event) => event.kind === kind);
}

// The model APIs' own stop reasons for a refusal: the package maps each to an error, and keeps the
// API's reason beside it.
const REFUSAL_REASONS: ReadonlySet<string> = new Set(['refusal', 'incomplete.content_filter']);

// A Responses refusal is a part of a completed message, which the package gives as text with the
// stop reason of any other end, so the stream's own events say whether the model refused.
function pickStop(message: AssistantMessage, isRefused: boolean): Stop | null {
  if (message.rawStopReason !== undefined && REFUSAL_REASONS.has(message.rawStopReason)) {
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
    return 'tool_uses';
  }

  return message.stopReason === 'stop' ? 'end' : null;
}

function toAnswerBlock(
  block: AssistantMessage['content'][number],
  keepsToolUses: boolean,
): AnswerBlock | 'malformed' | null {
  if (block.type === 'text') {
    return {
      type: 'text',
      text: block.text,
      ...(block.textSignature === undefined ? {} : { signature: block.textSignature }),
    };
  }

  if (block.type === 'thinking') {
    return {
      type: 'reasoning',
      text: block.thinking,
      ...(block.thinkingSignature === undefined ? {} : { signature: block.thinkingSignature }),
      ...(block.redacted === true ? { isRedacted: true as const } : {}),
    };
  }

  if (block.type !== 'toolCall' || !keepsToolUses) {
    return null;
  }

  const input: unknown = block.arguments;

  if (!isJsonObject(input)) {
    return 'malformed';
  }

  return {
    type: 'tool-use',
    id: block.id,
    name: block.name,
    input,
    ...(block.thoughtSignature === undefined ? {} : { signature: block.thoughtSignature }),
  };
}

import { isOneOf, isRecord } from '@zgeoff/std';
import { parseAnswerMessage } from '../protocol/parse-answer-message.ts';
import type { FailureKind, ModelEvent, ModelUsage, Stop } from '../types.ts';

const STOPS = ['end', 'tool_uses', 'output_cap', 'refusal'] as const satisfies readonly Stop[];

// out_of_memory is left out, because only the sandbox's own kill count shows one. not_allowed is,
// because only the host refuses to send.
const FAILURE_KINDS = [
  'overflow',
  'invalid_request',
  'auth',
  'billing',
  'quota',
  'account',
  'model_not_found',
  'rate_limit',
  'overloaded',
  'server_error',
  'sandbox',
  'unknown',
] as const satisfies readonly FailureKind[];

// The host accepts a frame from the guest only when it is one event in exactly the shape the loop
// reads, so a guest that parsed a hostile answer can hand the host nothing else.
export function parseProviderEvent(frame: unknown): ModelEvent | null {
  if (!isRecord(frame)) {
    return null;
  }

  const kind = frame['kind'];

  if (kind === 'text-delta' || kind === 'reasoning-delta') {
    return typeof frame['text'] === 'string' ? { kind, text: frame['text'] } : null;
  }

  const usage = frame['usage'] === undefined ? undefined : parseUsage(frame['usage']);

  if (usage === null) {
    return null;
  }

  const withUsage = usage === undefined ? {} : { usage };

  if (kind === 'failed') {
    const error = frame['error'];
    const detail = frame['detail'];
    const retryAtMs = frame['retryAtMs'];
    const isFree = frame['isFree'];

    if (retryAtMs !== undefined && !isCount(retryAtMs)) {
      return null;
    }

    if (isFree !== undefined && isFree !== true) {
      return null;
    }

    return typeof error === 'string' && isOneOf(error, FAILURE_KINDS) && typeof detail === 'string'
      ? {
          kind,
          error,
          detail,
          ...(retryAtMs === undefined ? {} : { retryAtMs }),
          ...(isFree === undefined ? {} : { isFree }),
          ...withUsage,
        }
      : null;
  }

  if (kind === 'answer') {
    const stop = frame['stop'];
    const maxTokens = frame['maxTokens'];

    if (maxTokens !== undefined && !isCount(maxTokens)) {
      return null;
    }

    const message = parseAnswerMessage(frame['message']);

    return typeof stop === 'string' && isOneOf(stop, STOPS) && message !== null
      ? { kind, message, stop, ...withUsage, ...(maxTokens === undefined ? {} : { maxTokens }) }
      : null;
  }

  return null;
}

function parseUsage(value: unknown): ModelUsage | null {
  if (!isRecord(value)) {
    return null;
  }

  const counts = ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens'].map(
    (key) => value[key],
  );

  const [inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens] = counts;

  if (
    !isCount(inputTokens) ||
    !isCount(cacheReadTokens) ||
    !isCount(cacheWriteTokens) ||
    !isCount(outputTokens)
  ) {
    return null;
  }

  const hourTokens = value['cacheWriteHourTokens'];

  if (hourTokens === undefined) {
    return { inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens };
  }

  // they are a part of all the cache writes
  if (!isCount(hourTokens) || hourTokens > cacheWriteTokens) {
    return null;
  }

  return {
    inputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    cacheWriteHourTokens: hourTokens,
    outputTokens,
  };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

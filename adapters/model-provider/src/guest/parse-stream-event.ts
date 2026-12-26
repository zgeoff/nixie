import { isRecord } from '@zgeoff/std';
import type { APIError, ModelUsage } from '../types.ts';
import type { StreamEvent } from './types.ts';

const TERMINAL_TYPES: ReadonlySet<string> = new Set([
  'response.completed',
  'response.incomplete',
  'response.done',
]);

// Never throws: an event it can't read says nothing. A terminal Responses event can repeat a refusal
// that no earlier event showed. A usage counts as reported only when it holds the counts, because
// the plan route can end a failed response with `usage: null`.
export function parseStreamEvent(event: unknown): readonly StreamEvent[] {
  if (!isRecord(event) || typeof event['type'] !== 'string') {
    return [];
  }

  const type = event['type'];

  if (type === 'message_start') {
    const message = event['message'];

    return isRecord(message) && isMessagesUsage(message['usage']) ? [{ kind: 'usage' }] : [];
  }

  if (TERMINAL_TYPES.has(type)) {
    const response = event['response'];

    if (!isRecord(response)) {
      return [];
    }

    // The plan route ends a failed response with response.done too.
    const isFailed = response['status'] === 'failed' && isRecord(response['error']);

    return [...(isFailed ? [toFailed(response)] : []), ...collectTerminalEvents(response)];
  }

  if (type === 'response.refusal.delta') {
    return [{ kind: 'refusal' }];
  }

  if (type === 'response.output_item.done') {
    return isRefusalItem(event['item']) ? [{ kind: 'refusal' }] : [];
  }

  if (type === 'response.failed') {
    const response = isRecord(event['response']) ? event['response'] : {};

    return [toFailed(response)];
  }

  if (type === 'error') {
    const fields = isRecord(event['error']) ? event['error'] : event;

    return [{ kind: 'failed', error: toAPIError(fields), usage: null, hasOutput: false }];
  }

  return [];
}

function isMessagesUsage(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value['input_tokens'] === 'number' &&
    typeof value['output_tokens'] === 'number'
  );
}

function toFailed(response: Readonly<Record<string, unknown>>): StreamEvent {
  const output = response['output'];

  return {
    kind: 'failed',
    error: toAPIError(response['error']),
    usage: toResponsesUsage(response['usage']),
    hasOutput: Array.isArray(output) && output.length > 0,
  };
}

function toAPIError(fields: unknown): APIError {
  if (!isRecord(fields)) {
    return { status: null, code: null, message: '' };
  }

  const code = pickText(fields['code']) ?? pickText(fields['type']);

  return { status: null, code, message: pickText(fields['message']) ?? '' };
}

function pickText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

// The Responses API counts the cached and cache-write tokens inside the input tokens.
function toResponsesUsage(value: unknown): ModelUsage | null {
  if (
    !isRecord(value) ||
    typeof value['input_tokens'] !== 'number' ||
    typeof value['output_tokens'] !== 'number'
  ) {
    return null;
  }

  const details = isRecord(value['input_tokens_details']) ? value['input_tokens_details'] : {};
  const cacheReadTokens = pickCount(details['cached_tokens']);
  const cacheWriteTokens = pickCount(details['cache_write_tokens']);

  return {
    inputTokens: Math.max(0, value['input_tokens'] - cacheReadTokens - cacheWriteTokens),
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens: value['output_tokens'],
  };
}

function pickCount(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

function collectTerminalEvents(response: Readonly<Record<string, unknown>>): StreamEvent[] {
  const output = response['output'];
  const items: readonly unknown[] = Array.isArray(output) ? output : [];

  const usage: StreamEvent[] =
    toResponsesUsage(response['usage']) === null ? [] : [{ kind: 'usage' }];

  const refusal: StreamEvent[] = items.some((item) => isRefusalItem(item))
    ? [{ kind: 'refusal' }]
    : [];

  return [...usage, ...refusal];
}

function isRefusalItem(item: unknown): boolean {
  if (!isRecord(item) || item['type'] !== 'message') {
    return false;
  }

  const content = item['content'];

  return (
    Array.isArray(content) &&
    content.some((part: unknown) => isRecord(part) && part['type'] === 'refusal')
  );
}

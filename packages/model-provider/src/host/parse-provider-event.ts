import { isOneOf, isRecord } from '@zgeoff/std';
import type {
  AnswerBlock,
  AnswerMessage,
  FailureKind,
  JsonObject,
  JsonValue,
  ProviderEvent,
  ProviderUsage,
  Stop,
} from '../types.ts';

const STOPS = ['end', 'calls', 'output_cap', 'refusal'] as const satisfies readonly Stop[];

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
  'unknown',
] as const satisfies readonly FailureKind[];

// The host accepts a frame from the guest only when it is one event in exactly the shape the loop
// reads, so a guest that parsed a hostile answer can hand the host nothing else.
export function parseProviderEvent(frame: unknown): ProviderEvent | null {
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

    return typeof error === 'string' && isOneOf(error, FAILURE_KINDS) && typeof detail === 'string'
      ? { kind, error, detail, ...withUsage }
      : null;
  }

  if (kind === 'answer') {
    const stop = frame['stop'];
    const message = parseAnswerMessage(frame['message']);

    return typeof stop === 'string' && isOneOf(stop, STOPS) && message !== null
      ? { kind, message, stop, ...withUsage }
      : null;
  }

  return null;
}

function parseUsage(value: unknown): ProviderUsage | null {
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

  return { inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function parseAnswerMessage(value: unknown): AnswerMessage | null {
  if (!isRecord(value) || value['role'] !== 'assistant' || !Array.isArray(value['content'])) {
    return null;
  }

  const source = value['source'];

  if (
    !isRecord(source) ||
    typeof source['provider'] !== 'string' ||
    typeof source['api'] !== 'string' ||
    typeof source['model'] !== 'string'
  ) {
    return null;
  }

  const content: AnswerBlock[] = [];

  for (const item of value['content']) {
    const block = parseBlock(item);

    if (block === null) {
      return null;
    }

    content.push(block);
  }

  return {
    role: 'assistant',
    content,
    source: { provider: source['provider'], api: source['api'], model: source['model'] },
  };
}

function parseBlock(value: unknown): AnswerBlock | null {
  if (!isRecord(value)) {
    return null;
  }

  const signature = value['signature'];

  if (signature !== undefined && typeof signature !== 'string') {
    return null;
  }

  const signed = signature === undefined ? {} : { signature };

  if (value['type'] === 'text' && typeof value['text'] === 'string') {
    return { type: 'text', text: value['text'], ...signed };
  }

  if (value['type'] === 'reasoning' && typeof value['text'] === 'string') {
    const isRedacted = value['isRedacted'];

    if (isRedacted !== undefined && isRedacted !== true) {
      return null;
    }

    return {
      type: 'reasoning',
      text: value['text'],
      ...signed,
      ...(isRedacted === true ? { isRedacted } : {}),
    };
  }

  const input = value['input'];

  if (
    value['type'] === 'call' &&
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    isJsonObject(input)
  ) {
    return { type: 'call', id: value['id'], name: value['name'], input, ...signed };
  }

  return null;
}

function isJsonObject(value: unknown): value is JsonObject {
  return (
    isRecord(value) &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => isJsonValue(item))
  );
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value);
  }

  if (Array.isArray(value)) {
    return value.every((item: unknown) => isJsonValue(item));
  }

  return isJsonObject(value);
}

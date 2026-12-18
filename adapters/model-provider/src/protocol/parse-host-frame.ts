import { isOneOf, isRecord } from '@zgeoff/std';
import type {
  ModelMessage,
  ModelPicture,
  ModelRequest,
  ProviderCredential,
  ProviderProfile,
  ToolSpec,
} from '../types.ts';
import { isJsonObject } from './is-json-object.ts';
import { isRequestNumber } from './is-request-number.ts';
import { parseAnswerMessage } from './parse-answer-message.ts';
import type { HostFrame } from './types.ts';

// The guest's check on each frame from the host. A frame it can't read ends the guest, which the
// host sees as a closed channel.
export function parseHostFrame(frame: unknown): HostFrame | null {
  if (!isRecord(frame) || !isRequestNumber(frame['request'])) {
    return null;
  }

  const request = frame['request'];

  if (frame['type'] === 'abort') {
    return { type: 'abort', request };
  }

  const profile = parseProfile(frame['profile']);
  const body = parseBody(frame['body']);

  if (frame['type'] !== 'request' || profile === null || body === null) {
    return null;
  }

  return { type: 'request', request, profile, body };
}

const APIS = ['anthropic-messages', 'openai-responses'] as const;
const EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const;
const LIFETIMES = ['short', 'long'] as const;

function parseProfile(value: unknown): ProviderProfile | null {
  if (!isRecord(value)) {
    return null;
  }

  const api = value['api'];
  const model = value['model'];
  const baseURL = value['baseURL'];
  const effort = value['effort'];
  const cacheLifetime = value['cacheLifetime'];
  const credential = parseCredential(value['credential']);

  if (
    typeof api !== 'string' ||
    !isOneOf(api, APIS) ||
    typeof model !== 'string' ||
    typeof baseURL !== 'string' ||
    typeof effort !== 'string' ||
    !isOneOf(effort, EFFORTS) ||
    typeof cacheLifetime !== 'string' ||
    !isOneOf(cacheLifetime, LIFETIMES) ||
    credential === null
  ) {
    return null;
  }

  const maxTokens = value['maxTokens'];

  if (maxTokens !== undefined && !isRequestNumber(maxTokens)) {
    return null;
  }

  return {
    api,
    model,
    baseURL,
    credential,
    effort,
    cacheLifetime,
    ...(maxTokens === undefined ? {} : { maxTokens }),
  };
}

function parseCredential(value: unknown): ProviderCredential | null {
  if (!isRecord(value)) {
    return null;
  }

  const kind = value['kind'];
  const accountID = value['accountID'];
  const planType = value['planType'];
  const endpoint = value['endpoint'];

  if (kind === 'openrouter_key') {
    return { kind, ...(typeof endpoint === 'string' ? { endpoint } : {}) };
  }

  if (kind === 'api_key' || kind === 'claude_plan') {
    return { kind };
  }

  return kind === 'chatgpt_plan' && typeof accountID === 'string' && typeof planType === 'string'
    ? { kind, accountID, planType }
    : null;
}

function parseBody(value: unknown): ModelRequest | null {
  if (!isRecord(value) || !Array.isArray(value['tools']) || !Array.isArray(value['messages'])) {
    return null;
  }

  const cacheKey = value['cacheKey'];
  const system = value['system'];
  const toolItems: readonly unknown[] = value['tools'];
  const messageItems: readonly unknown[] = value['messages'];
  const tools = toolItems.map((item) => parseTool(item));
  const messages = messageItems.map((item) => parseMessage(item));

  if (
    typeof cacheKey !== 'string' ||
    typeof system !== 'string' ||
    !tools.every((tool) => tool !== null) ||
    !messages.every((message) => message !== null)
  ) {
    return null;
  }

  return { cacheKey, system, tools, messages };
}

function parseTool(value: unknown): ToolSpec | null {
  if (!isRecord(value)) {
    return null;
  }

  const name = value['name'];
  const description = value['description'];
  const inputSchema = value['inputSchema'];

  return typeof name === 'string' && typeof description === 'string' && isJsonObject(inputSchema)
    ? { name, description, inputSchema }
    : null;
}

function parseMessage(value: unknown): ModelMessage | null {
  if (!isRecord(value)) {
    return null;
  }

  if (value['role'] === 'assistant') {
    return parseAnswerMessage(value);
  }

  const text = value['text'];
  const shown = parsePictures(value['pictures'] ?? []);

  if (typeof text !== 'string' || shown === null) {
    return null;
  }

  const pictures = shown.length === 0 ? {} : { pictures: shown };

  if (value['role'] === 'user') {
    return { role: 'user', text, ...pictures };
  }

  const callID = value['callID'];
  const name = value['name'];
  const isError = value['isError'];

  return value['role'] === 'result' &&
    typeof callID === 'string' &&
    typeof name === 'string' &&
    typeof isError === 'boolean'
    ? { role: 'result', callID, name, isError, text, ...pictures }
    : null;
}

function parsePictures(value: unknown): readonly ModelPicture[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const items: readonly unknown[] = value;
  const pictures = items.map((item) => parsePicture(item));

  return pictures.every((picture) => picture !== null) ? pictures : null;
}

function parsePicture(value: unknown): ModelPicture | null {
  if (!isRecord(value)) {
    return null;
  }

  const marker = value['marker'];
  const mediaType = value['mediaType'];
  const data = value['data'];

  return typeof mediaType === 'string' &&
    typeof data === 'string' &&
    (marker === undefined || typeof marker === 'string')
    ? { ...(marker === undefined ? {} : { marker }), mediaType, data }
    : null;
}

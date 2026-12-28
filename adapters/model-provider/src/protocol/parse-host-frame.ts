import { isOneOf, isRecord } from '@zgeoff/std';
import { EFFORTS } from '../constants.ts';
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
  const unlisted = value['unlisted'];

  if (maxTokens !== undefined && !isRequestNumber(maxTokens)) {
    return null;
  }

  const contextWindow = isRecord(unlisted) ? unlisted['contextWindow'] : undefined;

  if (unlisted !== undefined && !isRequestNumber(contextWindow)) {
    return null;
  }

  return {
    api,
    model,
    baseURL,
    credential,
    effort,
    cacheLifetime,
    ...(isRequestNumber(contextWindow) ? { unlisted: { contextWindow } } : {}),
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
  const upstream = value['upstream'];

  if (kind === 'api_key' || kind === 'claude_plan') {
    return { kind };
  }

  if (kind === 'openrouter_key') {
    return typeof upstream === 'string' ? { kind, upstream } : { kind };
  }

  return kind === 'chatgpt_plan' && typeof accountID === 'string' && typeof planType === 'string'
    ? { kind, accountID, planType }
    : null;
}

function parseBody(value: unknown): ModelRequest | null {
  if (!isRecord(value) || !Array.isArray(value['messages'])) {
    return null;
  }

  const cacheKey = value['cacheKey'];
  const toolChoice = value['toolChoice'];
  const system = value['system'];
  const maxTokens = value['maxTokens'];
  const messageItems: readonly unknown[] = value['messages'];
  const tools = parseTools(value['tools']);
  const messages = messageItems.map((item) => parseMessage(item));

  if (
    typeof cacheKey !== 'string' ||
    (toolChoice !== undefined && toolChoice !== 'none') ||
    typeof system !== 'string' ||
    tools === null ||
    !messages.every((message) => message !== null) ||
    (maxTokens !== undefined && !isRequestNumber(maxTokens))
  ) {
    return null;
  }

  return {
    cacheKey,
    ...(toolChoice === undefined ? {} : { toolChoice }),
    system,
    tools,
    messages,
    ...(maxTokens === undefined ? {} : { maxTokens }),
  };
}

function parseTools(value: unknown): readonly ToolSpec[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const items: readonly unknown[] = value;
  const tools = items.map((item) => parseTool(item));

  return tools.every((tool) => tool !== null) ? tools : null;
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

  const pictures = parsePictures(value['pictures']);

  if (pictures === null) {
    return null;
  }

  const pictured = pictures.length === 0 ? {} : { pictures };

  if (value['role'] === 'user') {
    return typeof value['text'] === 'string'
      ? { role: 'user', text: value['text'], ...pictured }
      : null;
  }

  if (value['role'] === 'assistant') {
    const message = parseAnswerMessage(value);
    const contextTokens = value['contextTokens'];

    if (message === null || contextTokens === undefined) {
      return message;
    }

    return isRequestNumber(contextTokens) ? { ...message, contextTokens } : null;
  }

  const toolUseID = value['toolUseID'];
  const name = value['name'];
  const isError = value['isError'];
  const text = value['text'];
  const loads = value['loads'] === undefined ? [] : parseTools(value['loads']);

  return value['role'] === 'result' &&
    typeof toolUseID === 'string' &&
    typeof name === 'string' &&
    typeof isError === 'boolean' &&
    typeof text === 'string' &&
    loads !== null
    ? {
        role: 'result',
        toolUseID,
        name,
        isError,
        text,
        ...pictured,
        ...(loads.length === 0 ? {} : { loads }),
      }
    : null;
}

// No picture at all reads as none, and one that the guest can't read makes the whole frame unreadable.
function parsePictures(value: unknown): readonly ModelPicture[] | null {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    return null;
  }

  const pictures = value.map((picture: unknown) => parsePicture(picture));

  return pictures.every((picture) => picture !== null) ? pictures : null;
}

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

function parsePicture(value: unknown): ModelPicture | null {
  if (!isRecord(value)) {
    return null;
  }

  const marker = value['marker'];
  const mediaType = value['mediaType'];
  const data = value['data'];

  return (marker === undefined || typeof marker === 'string') &&
    typeof mediaType === 'string' &&
    isOneOf(mediaType, MEDIA_TYPES) &&
    typeof data === 'string'
    ? { ...(marker === undefined ? {} : { marker }), mediaType, data }
    : null;
}

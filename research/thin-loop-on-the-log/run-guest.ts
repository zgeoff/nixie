import { connect } from 'node:net';
import { zstdDecompressSync } from 'node:zlib';
import { type AgentMessage, type AgentTool, runAgentLoopContinue } from '@earendil-works/pi-agent-core';
import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';
import { toolDeclarations } from './tool-declarations.ts';

// The guest: one model loop with no session and no storage. It takes its whole input from the
// host, tells the host each thing that happens and waits for the host's answer before it goes on,
// and asks the host to run each tool. It keeps nothing when it exits.
export interface GuestOptions {
  readonly socketPath: string;
  readonly provider: 'anthropic' | 'openai' | 'openai-codex';
  // the model gateway's plan route: the guest sends each request there with the route key, and
  // holds a stand-in token in place of the plan's own
  readonly planRouteURL?: string;
  // sends each request body to the host, so a live row can show its effective prompt
  readonly reportsPayloads?: boolean;
  readonly modelID: string;
  readonly baseURL?: string;
  // 'turn' keeps one process for the whole turn; 'step' exits after one model call and its tools
  readonly mode: 'turn' | 'step';
  readonly sessionID?: string;
  readonly disableContinuation?: boolean;
  readonly reasoning?: 'low' | 'medium' | 'high';
  // the guest kills itself after the stream ends and before it tells the host
  readonly killAfterStream?: boolean;
  readonly streamOptions?: Record<string, unknown>;
  // 'own' runs the loop written in this spike in place of the loop package
  readonly loop?: 'package' | 'own';
  // a summary request declares no tool
  readonly withoutTools?: boolean;
}

const options = JSON.parse(process.env.GUEST_OPTIONS ?? '{}') as GuestOptions;
const apiKey = process.env.MODEL_API_KEY ?? 'broker-placeholder';
const socket = connect(options.socketPath);
const waiting = new Map<number, (value: unknown) => void>();
const abort = new AbortController();
let nextID = 1;

socket.on(
  'data',
  makeFrameReader((frame) => {
    const { id, value, type } = frame as { id?: number; value?: unknown; type?: string };

    if (type === 'abort') {
      abort.abort();
    } else if (id !== undefined) {
      waiting.get(id)?.(value);
      waiting.delete(id);
    }
  }),
);
socket.on('close', () => process.exit(0));
await new Promise((resolve) => socket.once('connect', resolve));

function ask<T>(type: string, payload: object = {}): Promise<T> {
  const id = nextID;
  nextID += 1;

  return new Promise((resolve) => {
    waiting.set(id, resolve as (value: unknown) => void);
    writeFrame(socket, { id, type, ...payload });
  });
}

// The Codex adapter reads an account ID out of its token, so the stand-in is shaped as a JWT.
function buildStandInToken(): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

  return `${encode({ alg: 'none' })}.${encode({ 'https://api.openai.com/auth': { chatgpt_account_id: 'stand-in' } })}.stand-in`;
}

const credentials = new InMemoryCredentialStore();

if (options.planRouteURL !== undefined) {
  await credentials.modify('openai-codex', async () => ({
    type: 'oauth',
    access: buildStandInToken(),
    refresh: 'stand-in',
    expires: Date.now() + 86_400_000,
  }));
}

const models = createModels({ credentials });
const provider =
  options.provider === 'anthropic'
    ? anthropicProvider()
    : options.provider === 'openai'
      ? openaiProvider()
      : openaiCodexProvider();
models.setProvider(provider);
const listed = models.getModels(provider.id).find((model) => model.id === options.modelID);

if (listed === undefined) {
  throw new Error(`the provider lists no model ${options.modelID}`);
}

const model = options.baseURL === undefined ? listed : { ...listed, baseUrl: options.baseURL };

const tools: AgentTool[] = toolDeclarations.map((declaration) => ({
  name: declaration.name,
  description: declaration.description,
  parameters: declaration.parameters,
  label: declaration.name,
  replay: declaration.replay,
  execute: async (toolCallID) => {
    const outcome = await ask<{ text: string; isError: boolean }>('tool_call', { toolCallID });

    return { content: [{ type: 'text', text: outcome.text }], details: null, isError: outcome.isError };
  },
}));

const start = await ask<{ messages: AgentMessage[] }>('hello');

// Sends each request body to the host as the wire carries it, then sends the request: to the plan
// route with the route key when the guest has one, and to the provider otherwise.
async function sendAndReport(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  let body = init?.body;

  // The Codex adapter compresses its body with zstd, which the gateway does not read.
  if (body instanceof Uint8Array && headers.get('content-encoding') === 'zstd') {
    body = zstdDecompressSync(body).toString('utf8');
    headers.delete('content-encoding');
  }

  if (typeof body === 'string') {
    writeFrame(socket, { type: 'payload', payload: JSON.parse(body) });
  }

  if (options.planRouteURL === undefined) {
    return fetch(input, init);
  }

  headers.set('authorization', `Bearer ${apiKey}`);
  headers.delete('chatgpt-account-id');

  return fetch(options.planRouteURL, { ...init, headers, body });
}

const fetchOptions =
  options.planRouteURL === undefined && options.reportsPayloads !== true
    ? {}
    : {
        fetch: sendAndReport as typeof fetch,
        ...(options.planRouteURL === undefined ? {} : { transport: 'sse' as const }),
      };

await runAgentLoopContinue(
  { messages: start.messages, tools: options.withoutTools === true ? [] : tools },
  {
    model,
    ...(options.planRouteURL === undefined ? { apiKey } : {}),
    ...fetchOptions,
    maxRetries: 0,
    cacheRetention: 'short',
    ...(options.sessionID === undefined ? {} : { sessionId: options.sessionID }),
    ...(options.disableContinuation === undefined ? {} : { disableContinuation: options.disableContinuation }),
    ...(options.reasoning === undefined ? {} : { reasoning: options.reasoning }),
    ...options.streamOptions,
    convertToLlm: (messages) => messages as never,
    prepareRequest: async () => {
      await ask('request_starting');

      return undefined;
    },
    getSteeringMessages: async () => (await ask<{ messages: AgentMessage[] }>('steering')).messages,
    finishTurn: async () => {
      const { isFinal } = await ask<{ isFinal: boolean }>('turn_end');

      return options.mode === 'step' && !isFinal ? { action: 'end' } : undefined;
    },
  },
  async (event) => {
    if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
      writeFrame(socket, { type: 'delta', text: event.assistantMessageEvent.delta });
    } else if (event.type === 'message_end' && event.message.role === 'assistant') {
      if (options.killAfterStream === true) {
        process.kill(process.pid, 'SIGKILL');
      }

      await ask('assistant', { message: event.message });
    } else if (event.type === 'message_end' && event.message.role !== 'toolResult') {
      await ask('message', { message: event.message });
    }
  },
  abort.signal,
  (streamModel, context, streamOptions) => models.streamSimple(streamModel, context as never, streamOptions),
);

await ask('guest_done');
socket.end();
process.exit(0);

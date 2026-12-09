import { connect } from 'node:net';
import { normalizeContext } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';
import type { GuestOptions } from './run-guest.ts';

// The same guest with no loop package: a loop written here over the provider package alone. It
// speaks the same frames to the host, so every row runs on either guest.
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

const models = createModels();
const provider = options.provider === 'anthropic' ? anthropicProvider() : openaiProvider();
models.setProvider(provider);
const listed = models.getModels(provider.id).find((model) => model.id === options.modelID);

if (listed === undefined) {
  throw new Error(`the provider lists no model ${options.modelID}`);
}

const model = options.baseURL === undefined ? listed : { ...listed, baseUrl: options.baseURL };
type Message = Record<string, unknown> & { role: string };
const { messages } = await ask<{ messages: Message[] }>('hello');

for (;;) {
  messages.push(...(await ask<{ messages: Message[] }>('steering')).messages);
  await ask('request_starting');
  const stream = models.streamSimple(model, normalizeContext({ messages: messages as never }) as never, {
    apiKey,
    maxRetries: 0,
    cacheRetention: 'short',
    signal: abort.signal,
    ...(options.sessionID === undefined ? {} : { sessionId: options.sessionID }),
    ...(options.disableContinuation === undefined ? {} : { disableContinuation: options.disableContinuation }),
    ...(options.reasoning === undefined ? {} : { reasoning: options.reasoning }),
    ...options.streamOptions,
  });

  for await (const event of stream) {
    if (event.type === 'text_delta') {
      writeFrame(socket, { type: 'delta', text: event.delta });
    }
  }

  const answer = await stream.result();

  if (options.killAfterStream === true) {
    process.kill(process.pid, 'SIGKILL');
  }

  await ask('assistant', { message: answer });

  if (answer.stopReason === 'error' || answer.stopReason === 'aborted') {
    break;
  }

  const calls = answer.content.filter((block) => block.type === 'toolCall');
  const outcomes = await Promise.all(
    calls.map((call) => ask<{ text: string; isError: boolean }>('tool_call', { toolCallID: call.id })),
  );
  messages.push(
    answer as never,
    ...calls.map((call, index) => ({
      role: 'toolResult',
      toolCallId: call.id,
      toolName: call.name,
      content: [{ type: 'text', text: outcomes[index]?.text ?? '' }],
      isError: outcomes[index]?.isError ?? false,
      timestamp: 0,
    })),
  );
  const { isFinal } = await ask<{ isFinal: boolean }>('turn_end');

  if (isFinal || options.mode === 'step') {
    break;
  }
}

await ask('guest_done');
socket.end();
process.exit(0);

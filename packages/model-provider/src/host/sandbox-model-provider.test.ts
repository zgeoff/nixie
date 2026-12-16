import { expect, onTestFinished, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import { serveScriptedModelAPI } from '../test-utils/serve-scripted-model-api.ts';
import { startProcessGuest } from '../test-utils/start-process-guest.ts';
import type { ProviderEvent, ProviderRequest } from '../types.ts';
import type { GuestChannel } from './sandbox-model-provider.ts';
import { sandboxModelProvider } from './sandbox-model-provider.ts';

function setupTest(answers: readonly ScriptedAnswer[]) {
  const api = serveScriptedModelAPI(answers);

  onTestFinished(api.stop);

  const request: ProviderRequest = {
    cacheKey: 'thread-garden',
    system: 'You help with the garden.',
    tools: [],
    messages: [{ role: 'user', text: 'What should I plant?' }],
  };

  const profile = {
    api: 'anthropic-messages' as const,
    model: 'claude-haiku-5-5',
    baseURL: api.baseURL,
    credential: { kind: 'api_key' as const },
    effort: 'medium' as const,
    cacheLifetime: 'short' as const,
  };

  const readEvents = async (startGuest: () => Promise<GuestChannel>): Promise<ProviderEvent[]> => {
    const provider = sandboxModelProvider({ profile, startGuest });
    const events: ProviderEvent[] = [];

    for await (const event of provider.stream(request, new AbortController().signal)) {
      events.push(event);
    }

    return events;
  };

  const encoder = new TextEncoder();

  const buildFakeChannel = (frames: readonly unknown[]): GuestChannel => ({
    send: () => Promise.resolve(),
    messages: new ReadableStream<Uint8Array>({
      start: (controller) => {
        for (const frame of frames) {
          controller.enqueue(encoder.encode(JSON.stringify(frame)));
        }

        controller.close();
      },
    }),
    stop: () => Promise.resolve(),
  });

  return { api, readEvents, buildFakeChannel };
}

test('it streams an answer from the real guest entry in its own process, holding only the stand-in', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const events = await ctx.readEvents(() =>
    startProcessGuest({ PATH: Bun.env['PATH'] ?? '', ANTHROPIC_API_KEY: 'garden-env-key' }),
  );

  const [request] = ctx.api.requests;

  expect({ events, key: request?.headers['x-api-key'] }).toMatchObject({
    events: [
      { kind: 'text-delta', text: 'Peas.' },
      { kind: 'answer', stop: 'end', message: { content: [{ type: 'text', text: 'Peas.' }] } },
    ],
    key: CREDENTIAL_STAND_IN,
  });
});

test('it refuses a frame from the guest in a shape the loop does not read', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() =>
    Promise.resolve(ctx.buildFakeChannel([{ request: 0, kind: 'tool-run', text: 'rm' }])),
  );

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'unknown',
      detail: 'the provider guest sent a frame the host refused',
    },
  ]);
});

test('it fails a request whose guest closes before it answers', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() =>
    Promise.resolve(ctx.buildFakeChannel([{ request: 0, kind: 'text-delta', text: 'Pe' }])),
  );

  expect(events).toStrictEqual([
    { kind: 'text-delta', text: 'Pe' },
    {
      kind: 'failed',
      error: 'unknown',
      detail: 'the provider guest closed its channel before it answered',
    },
  ]);
});

test('it fails a request whose guest never starts', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() => Promise.reject(new Error('the sandbox is full')));

  expect(events).toStrictEqual([
    { kind: 'failed', error: 'unknown', detail: 'no provider guest started: the sandbox is full' },
  ]);
});

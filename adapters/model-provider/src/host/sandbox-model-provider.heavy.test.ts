import { expect, onTestFinished, test } from 'bun:test';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import { serveScriptedModelAPI } from '../test-utils/serve-scripted-model-api.ts';
import { spawnProcessGuest } from '../test-utils/spawn-process-guest.ts';
import type { ProcessGuest } from '../test-utils/spawn-process-guest.ts';
import type { MemoryKillRead, ModelEvent } from '../types.ts';
import type { GuestMemory } from './sandbox-model-provider.ts';
import { sandboxModelProvider } from './sandbox-model-provider.ts';

interface ReadPlan {
  // the sandbox's kill count the guest runs beside, when it counts kills as memory does
  readonly memory?: GuestMemory;
  readonly onEvent?: (event: ModelEvent) => void;
  readonly signal?: AbortSignal;
}

function setupTest(answers: readonly ScriptedAnswer[]) {
  const api = serveScriptedModelAPI(answers);

  onTestFinished(api.stop);

  const guest: ProcessGuest = spawnProcessGuest({ env: { PATH: Bun.env['PATH'] ?? '' } });

  onTestFinished(() => {
    guest.kill();
  });

  const clock = createFakeClock();

  const providerPlan = {
    profile: {
      api: 'anthropic-messages',
      model: 'claude-haiku-5-5',
      baseURL: api.baseURL,
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    clock,
  } as const;

  // streams the request, and calls onEvent with each event as it arrives
  const decoder = new TextDecoder();

  const sent: string[] = [];

  // the host's frames to the real guest, by type
  const send = (message: Uint8Array): Promise<void> => {
    const frame: unknown = JSON.parse(decoder.decode(message));
    const type = isRecord(frame) ? String(frame['type']) : '';

    sent.push(type);

    return guest.channel.send(message);
  };

  const readEvents = async (plan: ReadPlan): Promise<ModelEvent[]> => {
    const channel =
      plan.memory === undefined
        ? { ...guest.channel, send }
        : { ...guest.channel, send, memory: plan.memory };

    const provider = sandboxModelProvider({
      ...providerPlan,
      startGuest: () => Promise.resolve(channel),
    });

    const events: ModelEvent[] = [];

    for await (const event of provider.stream(
      {
        cacheKey: 'thread-garden',
        system: 'You help with the garden.',
        tools: [],
        messages: [{ role: 'user', text: 'What should I plant?' }],
      },
      plan.signal ?? new AbortController().signal,
    )) {
      events.push(event);
      plan.onEvent?.(event);
    }

    return events;
  };

  return { api, guest, clock, sent, readEvents };
}

test('it fails a request once when its guest process dies mid-stream, and the guest is gone', async () => {
  const ctx = setupTest([
    {
      ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Pe' }], stopReason: null }),
      isHeldOpen: true,
    },
  ]);

  const events = await ctx.readEvents({
    onEvent: (event) => {
      if (event.kind === 'text-delta') {
        ctx.guest.kill();
      }
    },
  });

  expect({ events, exitCode: await ctx.guest.exited }).toStrictEqual({
    events: [
      { kind: 'text-delta', text: 'Pe' },
      {
        kind: 'failed',
        error: 'guest',
        detail: 'the provider guest closed its channel before it answered',
      },
    ],
    exitCode: expect.any(Number),
  });
});

test('it fails a request once when its guest process dies before the API answers', async () => {
  const ctx = setupTest([
    { ...buildMessagesStream({ blocks: [], stopReason: null }), isHeldOpen: true },
  ]);

  const killOnRequest = async (): Promise<void> => {
    await waitFor(() => {
      expect(ctx.api.requests).toHaveLength(1);
    });

    ctx.guest.kill();
  };

  void killOnRequest();

  const events = await ctx.readEvents({});

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'guest',
      detail: 'the provider guest closed its channel before it answered',
    },
  ]);
});

test('it names the memory limit when the sandbox counts a kill of the guest process mid-request', async () => {
  const ctx = setupTest([
    { ...buildMessagesStream({ blocks: [], stopReason: null }), isHeldOpen: true },
  ]);

  const kills = { count: 4 };

  const killOnRequest = async (): Promise<void> => {
    await waitFor(() => {
      expect(ctx.api.requests).toHaveLength(1);
    });

    kills.count += 1;

    ctx.guest.kill();
  };

  void killOnRequest();

  const events = await ctx.readEvents({
    memory: {
      limitMiB: 512,
      killsBefore: Promise.resolve({ kind: 'count', kills: 4 }),
      readKills: (): Promise<MemoryKillRead> =>
        Promise.resolve({ kind: 'count', kills: kills.count }),
    },
  });

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'guest',
      detail: 'the provider guest ran out of memory in its 512 MiB sandbox',
    },
  ]);
});

test('it sends no request to the model API when the stop comes while the kill count from before the guest is pending', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const abort = new AbortController();

  const killsBefore = Promise.withResolvers<MemoryKillRead>();

  // the count arrives just after the stop, so only the stop can keep the request from leaving
  const stopDuringRead = async (): Promise<void> => {
    await waitFor(() => {
      expect(ctx.clock.delays).toContain(2000);
    });

    abort.abort();
    killsBefore.resolve({ kind: 'count', kills: 0 });
  };

  void stopDuringRead();

  const events = await ctx.readEvents({
    signal: abort.signal,
    memory: {
      limitMiB: 512,
      killsBefore: killsBefore.promise,
      readKills: (): Promise<MemoryKillRead> => Promise.resolve({ kind: 'count', kills: 0 }),
    },
  });

  const exitCode = await ctx.guest.exited;

  expect({ events, exitCode, sent: ctx.sent, requests: ctx.api.requests }).toStrictEqual({
    events: [{ kind: 'failed', error: 'unknown', detail: 'the request was stopped' }],
    exitCode: expect.any(Number),
    sent: [],
    requests: [],
  });
});

import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import { serveScriptedModelAPI } from '../test-utils/serve-scripted-model-api.ts';
import { spawnProcessGuest } from '../test-utils/spawn-process-guest.ts';
import { startProcessGuest } from '../test-utils/start-process-guest.ts';
import type { MemoryKillRead, ModelEvent, ModelRequest } from '../types.ts';
import type { GuestChannel } from './sandbox-model-provider.ts';
import { sandboxModelProvider } from './sandbox-model-provider.ts';

interface ChannelScript {
  // how the guest takes each frame; the default takes it at once
  readonly onSend?: (type: string) => Promise<void>;

  // the stop's own promise; the default ends at once
  readonly onStop?: () => Promise<void>;
}

function setupTest(answers: readonly ScriptedAnswer[]) {
  const api = serveScriptedModelAPI(answers);
  const clock = createFakeClock();

  const abort = new AbortController();

  onTestFinished(api.stop);

  const request: ModelRequest = {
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

  const readEvents = async (startGuest: () => Promise<GuestChannel>): Promise<ModelEvent[]> => {
    const provider = sandboxModelProvider({ profile, clock, startGuest });
    const events: ModelEvent[] = [];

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

  const sent: string[] = [];
  const stops = { count: 0 };
  const starts = { count: 0 };

  const decoder = new TextDecoder();

  const output = Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();

  const buildChannel = (script: ChannelScript): GuestChannel => ({
    send: (message) => {
      const frame: unknown = JSON.parse(decoder.decode(message));
      const type = isRecord(frame) ? String(frame['type']) : '';

      sent.push(type);

      return script.onSend?.(type) ?? Promise.resolve();
    },
    messages: new ReadableStream<Uint8Array>({
      start: (controller) => {
        output.resolve(controller);
      },
    }),
    stop: () => {
      stops.count += 1;

      return script.onStop?.() ?? Promise.resolve();
    },
  });

  // the guest sends a frame on its channel
  const writeGuestFrame = async (frame: unknown): Promise<void> => {
    const controller = await output.promise;

    controller.enqueue(encoder.encode(JSON.stringify(frame)));
  };

  // the guest's channel ends, as when its process exits
  const closeGuest = async (): Promise<void> => {
    const controller = await output.promise;

    controller.close();
  };

  const readStream = (startGuest: () => Promise<GuestChannel>) => {
    const events: ModelEvent[] = [];
    const state = { isDone: false };

    const provider = sandboxModelProvider({
      profile,
      clock,
      startGuest: () => {
        starts.count += 1;

        return startGuest();
      },
    });

    const done = (async () => {
      for await (const event of provider.stream(
        {
          cacheKey: 'thread-garden',
          system: '',
          tools: [],
          messages: [{ role: 'user', text: 'Plant?' }],
        },
        abort.signal,
      )) {
        events.push(event);
      }

      state.isDone = true;

      return events;
    })();

    return { done, state, events };
  };

  return {
    api,
    readEvents,
    buildFakeChannel,
    clock,
    abort,
    sent,
    stops,
    starts,
    buildChannel,
    writeGuestFrame,
    closeGuest,
    readStream,
  };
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

test("it runs no code that the guest's working folder plants in a Bun config", async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const folder = await mkdtemp(join(tmpdir(), 'model-guest-'));

  const marker = join(folder, 'planted-ran');

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  await Bun.write(join(folder, 'bunfig.toml'), 'preload = ["./planted.ts"]\n');

  await Bun.write(
    join(folder, 'planted.ts'),
    `await Bun.write(${JSON.stringify(marker)}, 'ran');\n`,
  );

  const events = await ctx.readEvents(() =>
    startProcessGuest({ PATH: Bun.env['PATH'] ?? '' }, folder),
  );

  const isPlantedRun = await Bun.file(marker).exists();

  expect({ last: events.at(-1), isPlantedRun }).toMatchObject({
    last: { kind: 'answer', stop: 'end' },
    isPlantedRun: false,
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
      error: 'sandbox',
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
      error: 'sandbox',
      detail: 'the provider guest closed its channel before it answered',
    },
  ]);
});

test('it fails a request whose guest never starts', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() => Promise.reject(new Error('the sandbox is full')));

  expect(events).toStrictEqual([
    { kind: 'failed', error: 'sandbox', detail: 'no provider guest started: the sandbox is full' },
  ]);
});

test('it starts no guest and sends nothing when the abort came before the request', async () => {
  const ctx = setupTest([]);

  ctx.abort.abort();

  const events = await ctx.readStream(() => Promise.resolve(ctx.buildChannel({}))).done;

  expect({ events, starts: ctx.starts.count, sent: ctx.sent }).toStrictEqual({
    events: [{ kind: 'failed', error: 'unknown', detail: 'the request was stopped' }],
    starts: 0,
    sent: [],
  });
});

test('it sends nothing and stops the guest when the abort came while the guest started', async () => {
  const ctx = setupTest([]);
  const started = Promise.withResolvers<GuestChannel>();
  const reading = ctx.readStream(() => started.promise);

  ctx.abort.abort();
  started.resolve(ctx.buildChannel({}));

  const events = await reading.done;

  await runClockUntil(ctx.clock, () => ctx.stops.count > 0, { maxMs: 10_000 });

  expect({ events, sent: ctx.sent, stops: ctx.stops.count }).toStrictEqual({
    events: [{ kind: 'failed', error: 'unknown', detail: 'the request was stopped' }],
    sent: [],
    stops: 1,
  });
});

test('it sends the abort, then stops a guest that never ends the request, within the wait', async () => {
  const ctx = setupTest([]);
  const requestSent = Promise.withResolvers<void>();

  const reading = ctx.readStream(() =>
    Promise.resolve(
      ctx.buildChannel({
        onSend: (type) => {
          if (type === 'request') {
            requestSent.resolve();
          }

          return Promise.resolve();
        },
      }),
    ),
  );

  await requestSent.promise;

  ctx.abort.abort();

  await runClockUntil(ctx.clock, () => reading.state.isDone, { maxMs: 10_000 });

  const events = await reading.done;

  expect({ events, sent: ctx.sent, stops: ctx.stops.count }).toStrictEqual({
    events: [
      {
        kind: 'failed',
        error: 'unknown',
        detail: 'the provider guest did not end the request within 5000 ms of the abort',
      },
    ],
    sent: ['request', 'abort'],
    stops: 1,
  });
});

test('it aborts a request whose frame the guest never takes', async () => {
  const ctx = setupTest([]);
  const requestSeen = Promise.withResolvers<void>();

  const reading = ctx.readStream(() =>
    Promise.resolve(
      ctx.buildChannel({
        onSend: (type) => {
          if (type === 'request') {
            requestSeen.resolve();

            return new Promise(() => {});
          }

          return Promise.resolve();
        },
      }),
    ),
  );

  await requestSeen.promise;

  ctx.abort.abort();

  await runClockUntil(ctx.clock, () => reading.state.isDone, { maxMs: 10_000 });

  const events = await reading.done;

  expect({ last: events.at(-1), stops: ctx.stops.count }).toStrictEqual({
    last: {
      kind: 'failed',
      error: 'unknown',
      detail: 'the provider guest did not end the request within 5000 ms of the abort',
    },
    stops: 1,
  });
});

test("it takes the usage of the guest's end frame though the abort frame never leaves", async () => {
  const ctx = setupTest([]);
  const abortSeen = Promise.withResolvers<void>();
  const requestSent = Promise.withResolvers<void>();

  const reading = ctx.readStream(() =>
    Promise.resolve(
      ctx.buildChannel({
        onSend: (type) => {
          if (type === 'abort') {
            abortSeen.resolve();

            return new Promise(() => {});
          }

          requestSent.resolve();

          return Promise.resolve();
        },
      }),
    ),
  );

  await requestSent.promise;

  ctx.abort.abort();

  await abortSeen.promise;

  const usage = { inputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 20 };

  await ctx.writeGuestFrame({ request: 0, kind: 'text-delta', text: 'late' });

  await ctx.writeGuestFrame({
    request: 0,
    kind: 'failed',
    error: 'unknown',
    detail: 'the request was stopped',
    usage,
  });

  const events = await reading.done;

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'unknown',
      detail: 'the request was stopped',
      usage,
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
    },
  ]);
});

test("it names the profile's model on a failure that reported usage, whatever the guest named", async () => {
  const ctx = setupTest([]);
  const usage = { inputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 20 };

  const events = await ctx.readEvents(() =>
    Promise.resolve(
      ctx.buildFakeChannel([
        {
          request: 0,
          kind: 'failed',
          error: 'server_error',
          detail: 'down',
          usage,
          source: { provider: 'other', api: 'other', model: 'a-free-model' },
        },
      ]),
    ),
  );

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'server_error',
      detail: 'down',
      usage,
      source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
    },
  ]);
});

test('it ends a stopped request as stopped, not as a guest failure, when the guest closes its channel after the abort', async () => {
  const ctx = setupTest([]);
  const requestSent = Promise.withResolvers<void>();
  const abortSent = Promise.withResolvers<void>();

  const reading = ctx.readStream(() =>
    Promise.resolve(
      ctx.buildChannel({
        onSend: (type) => {
          if (type === 'abort') {
            abortSent.resolve();
          }

          requestSent.resolve();

          return Promise.resolve();
        },
      }),
    ),
  );

  await requestSent.promise;

  ctx.abort.abort();

  await abortSent.promise;

  await ctx.closeGuest();

  const events = await reading.done;

  expect(events).toStrictEqual([
    { kind: 'failed', error: 'unknown', detail: 'the request was stopped' },
  ]);
});

test('it ends the request when the guest refuses the request frame', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readStream(() =>
    Promise.resolve(
      ctx.buildChannel({ onSend: () => Promise.reject(new Error('the channel closed')) }),
    ),
  ).done;

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'sandbox',
      detail: 'the provider guest closed its channel before it answered',
    },
  ]);
});

test('it ends the request without waiting on a guest whose stop never ends', async () => {
  const ctx = setupTest([]);
  const requestSent = Promise.withResolvers<void>();

  const reading = ctx.readStream(() =>
    Promise.resolve(
      ctx.buildChannel({
        onSend: () => {
          requestSent.resolve();

          return Promise.resolve();
        },
        onStop: () => new Promise(() => {}),
      }),
    ),
  );

  await requestSent.promise;

  await ctx.writeGuestFrame({
    request: 0,
    kind: 'failed',
    error: 'rate_limit',
    detail: 'slow down',
  });

  await runClockUntil(ctx.clock, () => reading.state.isDone, { maxMs: 10_000 });

  const ended = await reading.done;

  expect(ended).toStrictEqual([{ kind: 'failed', error: 'rate_limit', detail: 'slow down' }]);
});

test.each([
  { title: 'took the request', takesRequest: true },
  { title: 'never took the request', takesRequest: false },
])(
  'it ends a request as a sandbox failure once the sandbox of a quiet guest that $title stops answering',
  async (row) => {
    const ctx = setupTest([]);
    const requestSeen = Promise.withResolvers<void>();

    const reading = ctx.readStream(() =>
      Promise.resolve({
        ...ctx.buildChannel({
          onSend: () => {
            requestSeen.resolve();

            return row.takesRequest ? Promise.resolve() : new Promise(() => {});
          },
        }),
        memory: {
          limitMiB: 512,
          killsBefore: Promise.resolve({ kind: 'count', kills: 0 }),
          readKills: () => new Promise(() => {}),
        },
      }),
    );

    await requestSeen.promise;
    await runClockUntil(ctx.clock, () => reading.state.isDone, { maxMs: 90_000 });

    const events = await reading.done;

    expect({ events, stops: ctx.stops.count }).toStrictEqual({
      events: [
        {
          kind: 'failed',
          error: 'sandbox',
          detail: 'the sandbox of the provider guest stopped answering',
        },
      ],
      stops: 1,
    });
  },
);

test('it waits on a guest that stays quiet for as long as its sandbox answers', async () => {
  const ctx = setupTest([]);
  const requestSeen = Promise.withResolvers<void>();
  const checks = { count: 0 };

  const reading = ctx.readStream(() =>
    Promise.resolve({
      ...ctx.buildChannel({
        onSend: () => {
          requestSeen.resolve();

          return Promise.resolve();
        },
      }),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 0 }),
        readKills: () => {
          checks.count += 1;

          return Promise.resolve({ kind: 'count', kills: 0 });
        },
      },
    }),
  );

  await requestSeen.promise;
  await runClockUntil(ctx.clock, () => checks.count === 3, { maxMs: 300_000 });

  await ctx.writeGuestFrame({
    request: 0,
    kind: 'failed',
    error: 'overloaded',
    detail: 'the API is overloaded',
  });

  const events = await reading.done;

  expect(events).toStrictEqual([
    { kind: 'failed', error: 'overloaded', detail: 'the API is overloaded' },
  ]);
});

test('it stops asking whether the sandbox works once the request ends', async () => {
  const ctx = setupTest([]);
  const requestSeen = Promise.withResolvers<void>();
  const asked: AbortSignal[] = [];

  const reading = ctx.readStream(() =>
    Promise.resolve({
      ...ctx.buildChannel({
        onSend: () => {
          requestSeen.resolve();

          return Promise.resolve();
        },
      }),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 0 }),
        readKills: (signal) => {
          asked.push(signal);

          return new Promise(() => {});
        },
      },
    }),
  );

  await requestSeen.promise;
  await runClockUntil(ctx.clock, () => asked.length === 1, { maxMs: 90_000 });

  await ctx.writeGuestFrame({
    request: 0,
    kind: 'failed',
    error: 'overloaded',
    detail: 'the API is overloaded',
  });

  await reading.done;

  await waitFor(() => {
    expect(asked[0]?.aborted).toBe(true);
  });
});

test('it names the memory limit when the kill count rose while the guest closed its channel', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() =>
    Promise.resolve({
      ...ctx.buildFakeChannel([{ request: 0, kind: 'text-delta', text: 'Pe' }]),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 2 }),
        readKills: () => Promise.resolve({ kind: 'count', kills: 3 }),
      },
    }),
  );

  expect(events).toStrictEqual([
    { kind: 'text-delta', text: 'Pe' },
    {
      kind: 'failed',
      error: 'out_of_memory',
      detail: 'the guest ran out of memory in its 512 MiB sandbox',
    },
  ]);
});

test('it takes the kill count from before the guest from the sandbox, and reads it again only after the channel closed', async () => {
  const ctx = setupTest([]);
  const steps: string[] = [];

  const reading = ctx.readStream(() =>
    Promise.resolve({
      ...ctx.buildChannel({
        onSend: (type) => {
          steps.push(type);

          return Promise.resolve();
        },
      }),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 0 }),
        readKills: () => {
          steps.push('read');

          return Promise.resolve({ kind: 'count', kills: 0 });
        },
      },
    }),
  );

  await ctx.writeGuestFrame({ request: 0, kind: 'text-delta', text: 'Pe' });

  await waitFor(() => {
    expect(reading.events).toHaveLength(1);
  });

  steps.push('closed');

  await ctx.closeGuest();

  await reading.done;

  expect(steps).toStrictEqual(['request', 'closed', 'read']);
});

test("it keeps the guest's own failure as it is when the kill count rose", async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() =>
    Promise.resolve({
      ...ctx.buildFakeChannel([
        { request: 0, kind: 'failed', error: 'overloaded', detail: 'the API is overloaded' },
      ]),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 0 }),
        readKills: () => Promise.resolve({ kind: 'count', kills: 1 }),
      },
    }),
  );

  expect(events).toStrictEqual([
    { kind: 'failed', error: 'overloaded', detail: 'the API is overloaded' },
  ]);
});

test('it keeps the closed-channel failure when the kill count read throws', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() =>
    Promise.resolve({
      ...ctx.buildFakeChannel([]),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 0 }),
        readKills: () => Promise.reject(new Error('the sandbox runtime went away')),
      },
    }),
  );

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'sandbox',
      detail: 'the provider guest closed its channel before it answered',
    },
  ]);
});

test('it names the memory limit when the guest refused the request frame and the kill count rose', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() =>
    Promise.resolve({
      ...ctx.buildFakeChannel([]),
      send: () => Promise.reject(new Error('the channel closed')),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 4 }),
        readKills: () => Promise.resolve({ kind: 'count', kills: 5 }),
      },
    }),
  );

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'out_of_memory',
      detail: 'the guest ran out of memory in its 512 MiB sandbox',
    },
  ]);
});

test('it names the memory limit when the guest sent a frame the host refused and the kill count rose', async () => {
  const ctx = setupTest([]);

  const events = await ctx.readEvents(() =>
    Promise.resolve({
      ...ctx.buildFakeChannel([{ request: 0, kind: 'text-delta' }]),
      memory: {
        limitMiB: 512,
        killsBefore: Promise.resolve({ kind: 'count', kills: 4 }),
        readKills: () => Promise.resolve({ kind: 'count', kills: 5 }),
      },
    }),
  );

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'out_of_memory',
      detail: 'the guest ran out of memory in its 512 MiB sandbox',
    },
  ]);
});

test('it sends nothing and stops the guest when the stop comes while the kill count from before is pending', async () => {
  const ctx = setupTest([]);
  const killsBefore = Promise.withResolvers<MemoryKillRead>();

  const reading = ctx.readStream(() =>
    Promise.resolve({
      ...ctx.buildChannel({}),
      memory: {
        limitMiB: 512,
        killsBefore: killsBefore.promise,
        readKills: () => Promise.resolve({ kind: 'count', kills: 0 }),
      },
    }),
  );

  await waitFor(() => {
    expect(ctx.clock.delays).toContain(2000);
  });

  ctx.abort.abort();
  killsBefore.resolve({ kind: 'count', kills: 0 });

  await runClockUntil(ctx.clock, () => reading.state.isDone, { maxMs: 10_000 });

  const events = await reading.done;

  expect({ events, sent: ctx.sent, stops: ctx.stops.count }).toStrictEqual({
    events: [{ kind: 'failed', error: 'unknown', detail: 'the request was stopped' }],
    sent: [],
    stops: 1,
  });
});

test('it sends no request to the model API from the real guest when the stop comes while the kill count from before is pending', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const guest = spawnProcessGuest({ env: { PATH: Bun.env['PATH'] ?? '' } });

  onTestFinished(guest.kill);

  const sent: Uint8Array[] = [];
  const killsBefore = Promise.withResolvers<MemoryKillRead>();

  const reading = ctx.readStream(() =>
    Promise.resolve({
      ...guest.channel,
      send: (message) => {
        sent.push(message);

        return guest.channel.send(message);
      },
      memory: {
        limitMiB: 512,
        killsBefore: killsBefore.promise,
        readKills: () => Promise.resolve({ kind: 'count', kills: 0 }),
      },
    }),
  );

  await waitFor(() => {
    expect(ctx.clock.delays).toContain(2000);
  });

  // the count arrives just after the stop, so only the stop can keep the request from leaving
  ctx.abort.abort();
  killsBefore.resolve({ kind: 'count', kills: 0 });

  const events = await reading.done;
  const exitCode = await guest.exited;

  expect({ events, exitCode, sent, requests: ctx.api.requests }).toStrictEqual({
    events: [{ kind: 'failed', error: 'unknown', detail: 'the request was stopped' }],
    exitCode: expect.any(Number),
    sent: [],
    requests: [],
  });
});

test('it sends the request with no baseline once the kill count from before takes longer than 2 s', async () => {
  const ctx = setupTest([]);

  const reading = ctx.readStream(() =>
    Promise.resolve({
      ...ctx.buildChannel({
        onSend: () => Promise.reject(new Error('the channel closed')),
      }),
      memory: {
        limitMiB: 512,
        killsBefore: new Promise<MemoryKillRead>(() => {}),
        readKills: () => Promise.resolve({ kind: 'count', kills: 5 }),
      },
    }),
  );

  await runClockUntil(ctx.clock, () => reading.state.isDone, { maxMs: 10_000 });

  const events = await reading.done;

  expect({ events, sent: ctx.sent }).toStrictEqual({
    events: [
      {
        kind: 'failed',
        error: 'sandbox',
        detail: 'the provider guest closed its channel before it answered',
      },
    ],
    sent: ['request'],
  });
});

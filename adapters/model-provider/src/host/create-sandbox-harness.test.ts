import { expect, test } from 'bun:test';
import type { OpenGuest, RequestGuest, SendOut } from '@heynixie/agent';
import { SendRefusedError } from '@heynixie/kernel';
import type { ExecStream, FileSpec, StreamExit } from '@heynixie/sandbox';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { runModelGuest } from '../guest/run-model-guest.ts';
import { HOST_FRAME_LIMIT_BYTES } from '../protocol/constants.ts';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import { buildResponsesStream } from '../test-utils/build-responses-stream.ts';
import { buildScriptedFetch } from '../test-utils/build-scripted-fetch.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import type { ModelEvent, ModelRequest, ProviderProfile } from '../types.ts';
import { createSandboxHarness } from './create-sandbox-harness.ts';
import { toGuestProfile } from './to-guest-profile.ts';

interface WayOut {
  readonly profile: ProviderProfile;
  readonly send: SendOut;
}

function setupTest() {
  const clock = createFakeClock();

  const script = new TextEncoder().encode('the guest script');

  const built = createSandboxHarness({ image: 'guest:1', guestScript: script, clock });

  // Each request that a guest sent out of its sandbox, in order.
  const asked: string[] = [];

  // What the sandboxes held under each path, each time a script was written.
  const written: string[][] = [];

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const answerGuest = (key: string | null, request: Request) => {
    asked.push(new URL(request.url).pathname);

    return built.kind.answer?.(key, request, null) ?? Promise.resolve(Response.error());
  };

  // Runs the real guest's code in this process, whose way out is the kind's answer.
  const startStream = (key: string): ExecStream => {
    const input = new TransformStream<unknown, unknown>();
    const output = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>();

    const frames = input.writable.getWriter();
    const messages = output.writable.getWriter();
    const exit = Promise.withResolvers<StreamExit>();

    void runModelGuest({
      frames: input.readable,
      write: (frame) => messages.write(encoder.encode(JSON.stringify(frame))),
      send: (url, init) => answerGuest(key, new Request(url, init)),
    });

    return {
      messages: output.readable,
      send: (message) => frames.write(JSON.parse(decoder.decode(message))),
      exit: exit.promise,
      stop: () =>
        Promise.resolve({
          code: 0,
          signal: null,
          stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
        }),
    };
  };

  const createGuest = (key: string, sandboxID = 'first'): RequestGuest => ({
    sandboxID,
    exec: () => Promise.reject(new Error('the harness runs no other command')),
    spawn: () => Promise.resolve(startStream(key)),
    copyIn: (files: readonly FileSpec[]) => {
      written.push(files.map((file) => `${file.path}: ${decoder.decode(file.content)}`));

      return Promise.resolve();
    },
    copyOut: () => Promise.reject(new Error('the harness reads no file')),
    readFilePaths: () => Promise.reject(new Error('the harness reads no file')),
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
  });

  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://models.example.test/anthropic',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  const request: ModelRequest = {
    cacheKey: 'conversation',
    system: 'You help with the garden.',
    tools: [],
    messages: [{ role: 'user', text: 'What should I plant?' }],
  };

  return {
    built,
    clock,
    asked,
    written,
    profile,
    request,
    createGuest,
    answerGuest,

    buildAnswer: (text: string): ScriptedAnswer =>
      buildMessagesStream({ blocks: [{ type: 'text', text }], stopReason: 'end_turn' }),

    // One provider, with the way out that adds its own credential.
    createProvider: (name: string, answers: readonly ScriptedAnswer[]) => {
      const api = buildScriptedFetch(answers);
      const own: ProviderProfile = { ...profile, baseURL: `https://${name}.example.test/api` };

      return {
        profile: own,
        send: (url: string, init: RequestInit) => {
          const headers = new Headers(init.headers);

          headers.set('x-api-key', `${name}-secret`);

          return api.send(url, { ...init, headers });
        },
        requests: api.requests,
      };
    },
    readEvents: (
      way: WayOut,
      openGuest: OpenGuest,
      signal: AbortSignal = new AbortController().signal,
    ): Promise<ModelEvent[]> =>
      Array.fromAsync(built.harness(way.profile, way.send, openGuest).stream(request, signal)),
  };
}

test('it runs its guests with no network, in the limits of a model guest', () => {
  const ctx = setupTest();

  expect(ctx.built.kind).toStrictEqual({
    name: 'guest',
    image: 'guest:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    answer: expect.any(Function),
    carryOver: null,
  });
});

test('it carries a request of 64 MiB at most', () => {
  const ctx = setupTest();
  const north = ctx.createProvider('north', []);

  const provider = ctx.built.harness(north.profile, north.send, () =>
    Promise.reject(new Error('the test opens no sandbox')),
  );

  expect(provider.maxRequestBytes).toBe(67_108_864);
});

test('it carries a smaller request beside a long profile, so the guest still reads both in one frame', () => {
  const ctx = setupTest();
  const north = ctx.createProvider('north', []);

  // The guest reads the path percent-encoded, which takes 3 times the bytes.
  const path = 'é'.repeat(200_000);
  const profile = { ...north.profile, baseURL: `${north.profile.baseURL}/${path}` };

  const provider = ctx.built.harness(profile, north.send, () =>
    Promise.reject(new Error('the test opens no sandbox')),
  );

  const frame = JSON.stringify({
    type: 'request',
    request: 0,
    profile: toGuestProfile(profile, '3f0c9a52-7d1e-4b86-a2c4-91d05e7b6f38'),
    body: null,
  });

  // How much of a frame a request at the limit leaves unused.
  const spare = HOST_FRAME_LIMIT_BYTES - Buffer.byteLength(frame) - (provider.maxRequestBytes ?? 0);

  expect(spare).toBe(0);
});

test('it sends two requests at once in one sandbox each to its own provider, with its own credential', async () => {
  const ctx = setupTest();
  const north = ctx.createProvider('north', [ctx.buildAnswer('Peas.')]);
  const south = ctx.createProvider('south', [ctx.buildAnswer('Beans.')]);

  // Each open of one sandbox gets an object of its own.
  const openGuest = () => Promise.resolve(ctx.createGuest('conversation'));

  const [fromNorth, fromSouth] = await Promise.all([
    ctx.readEvents(north, openGuest),
    ctx.readEvents(south, openGuest),
  ]);

  const readRequests = (provider: typeof north) =>
    provider.requests.map((sent) => `${sent.url} ${String(sent.headers['x-api-key'])}`);

  expect({
    north: { first: fromNorth[0], requests: readRequests(north) },
    south: { first: fromSouth[0], requests: readRequests(south) },
    scripts: ctx.written.length,
  }).toStrictEqual({
    north: {
      first: { kind: 'text-delta', text: 'Peas.' },
      requests: ['https://north.example.test/api/v1/messages?beta=true north-secret'],
    },
    south: {
      first: { kind: 'text-delta', text: 'Beans.' },
      requests: ['https://south.example.test/api/v1/messages?beta=true south-secret'],
    },
    scripts: 1,
  });
});

test('it refuses a guest that asks under an ID that is unknown, has ended or belongs to another sandbox, and one that asks twice', async () => {
  const ctx = setupTest();
  const way = ctx.createProvider('north', [{ kind: 'stream', events: [], isHeldOpen: true }]);

  const stop = new AbortController();

  const reading = ctx.readEvents(
    way,
    () => Promise.resolve(ctx.createGuest('conversation')),
    stop.signal,
  );

  await waitFor(() => {
    expect(way.requests).toHaveLength(1);
  });

  const [open = ''] = ctx.asked;

  const askWith = async (key: string | null, path: string) => {
    const response = await ctx.answerGuest(
      key,
      new Request(`http://127.0.0.1:8901${path}`, {
        method: 'POST',
        headers: { 'x-api-key': CREDENTIAL_STAND_IN },
        body: '{}',
      }),
    );

    return response.status;
  };

  const unknown = await askWith('conversation', open.replace(/^\/[^/]+/u, '/another-id'));
  const elsewhere = await askWith('task-roses', open);
  const keyless = await askWith(null, open);
  const again = await askWith('conversation', open);

  stop.abort();

  await reading;

  const ended = await askWith('conversation', open);

  expect({ unknown, elsewhere, keyless, again, ended, sent: way.requests.length }).toStrictEqual({
    unknown: 404,
    elsewhere: 404,
    keyless: 404,
    again: 409,
    ended: 404,
    sent: 1,
  });
});

test("it sends the provider no host or hop-by-hop header of the guest's, and gives the guest no framing header of the provider's", async () => {
  const ctx = setupTest();
  const forwarded: string[][] = [];
  const asked = Promise.withResolvers<string>();
  const guest = ctx.createGuest('conversation');
  const over = Promise.withResolvers<void>();

  const reading = ctx.readEvents(
    {
      profile: ctx.profile,
      send: (_url, init) => {
        forwarded.push([...new Headers(init.headers).keys()]);

        return Promise.resolve(
          new Response('{}', {
            headers: { 'content-encoding': 'gzip', 'transfer-encoding': 'chunked', etag: 'a' },
          }),
        );
      },
    },
    () =>
      Promise.resolve({
        ...guest,

        // takes the request and sends nothing, so the test can send it with headers of its own
        spawn: async (command) => {
          const stream = await guest.spawn(command);

          return {
            ...stream,
            messages: new ReadableStream({
              start: async (controller) => {
                await over.promise;

                controller.close();
              },
            }),
            send: (message) => {
              asked.resolve(new TextDecoder().decode(message));

              return Promise.resolve();
            },
          };
        },
      }),
  );

  const frame = await asked.promise;

  const requestID = /[0-9a-f]{8}-[0-9a-f-]{27}/u.exec(frame)?.[0];

  const response = await ctx.answerGuest(
    'conversation',
    new Request(`http://127.0.0.1:8901/${String(requestID)}/anthropic/v1/messages`, {
      method: 'POST',
      headers: {
        host: '127.0.0.1:8901',
        connection: 'keep-alive',
        'keep-alive': 'timeout=5',
        'proxy-authorization': 'Basic Z3Vlc3Q6Z3Vlc3Q=',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: ctx.profile.model,
        messages: [],
        max_tokens: 100,
        stream: true,
      }),
    }),
  );

  over.resolve();

  await reading;

  expect({ forwarded, relayed: [...response.headers.keys()] }).toStrictEqual({
    forwarded: [['anthropic-version', 'content-type']],
    relayed: ['etag'],
  });
});

test.each([
  { title: 'a rate limit', status: 429, isFree: true },
  { title: 'a refused key', status: 401, isFree: true },
  { title: 'an overload', status: 529, isFree: true },
  { title: 'an error of the server', status: 500, isFree: undefined },
  { title: 'the timeout of a gateway', status: 504, type: 'overloaded_error', isFree: undefined },
])('it says whether $title cost nothing', async (row) => {
  const ctx = setupTest();

  const way = ctx.createProvider('north', [
    {
      kind: 'error',
      status: row.status,
      body: { type: 'error', error: { type: row.type ?? 'api_error', message: 'no' } },
    },
  ]);

  const events = await ctx.readEvents(way, () => Promise.resolve(ctx.createGuest('conversation')));

  expect(
    events.map((event) => (event.kind === 'failed' ? [event.kind, event.isFree] : [event.kind])),
  ).toStrictEqual([['failed', row.isFree]]);
});

test.each([
  { title: 'before the model said anything', items: [], isFree: true },
  {
    title: 'after its first words',
    items: [{ type: 'message', id: 'msg-1', text: 'Peas' } as const],
    isFree: undefined,
  },
  {
    title: 'after a tool call, which streams no words',
    items: [
      { type: 'function_call', id: 'fc-1', callID: 'call-1', name: 'dig', input: {} } as const,
    ],
    isFree: undefined,
  },
])('it says whether a rate limit in the stream cost nothing $title', async (row) => {
  const ctx = setupTest();
  const said = buildResponsesStream({ items: row.items, status: null });

  const way = ctx.createProvider('north', [
    {
      ...said,
      events: [
        ...said.events,
        { type: 'error', code: 'rate_limit_exceeded', message: 'slow down' },
      ],
    },
  ]);

  const profile: ProviderProfile = {
    ...way.profile,
    api: 'openai-responses',
    model: 'gpt-6.2-sol',
  };

  const events = await ctx.readEvents({ ...way, profile }, () =>
    Promise.resolve(ctx.createGuest('conversation')),
  );

  const failures = events.flatMap((event) =>
    event.kind === 'failed' ? [[event.error, event.isFree]] : [],
  );

  expect(failures).toStrictEqual([['rate_limit', row.isFree]]);
});

test.each([
  {
    title: 'nixie refused to send',
    error: new SendRefusedError('a rule denies it', { changed: 'nothing' }),
    isFree: true,
  },
  { title: 'broke on its way', error: new Error('the socket closed'), isFree: undefined },
])('it says whether a request that $title cost nothing', async (row) => {
  const ctx = setupTest();

  const events = await ctx.readEvents(
    { profile: ctx.profile, send: () => Promise.reject(row.error) },
    () => Promise.resolve(ctx.createGuest('conversation')),
  );

  expect(
    events.map((event) => (event.kind === 'failed' ? [event.kind, event.isFree] : [event.kind])),
  ).toStrictEqual([['failed', row.isFree]]);
});

test('it ends what a request has out to the provider when the request is stopped, though the guest never hears of it', async () => {
  const ctx = setupTest();
  const sent = Promise.withResolvers<AbortSignal | null | undefined>();

  const stop = new AbortController();

  const guest = ctx.createGuest('conversation');

  const reading = ctx.readEvents(
    {
      profile: ctx.profile,
      send: (_url, init) => {
        sent.resolve(init.signal);

        return new Promise(() => {});
      },
    },
    () =>
      Promise.resolve({
        ...guest,
        spawn: async (command) => {
          const stream = await guest.spawn(command);

          // The abort frame never reaches the guest, as when its sandbox hangs.
          return {
            ...stream,
            send: (message) =>
              new TextDecoder().decode(message).includes('"type":"abort"')
                ? new Promise(() => {})
                : stream.send(message),
          };
        },
      }),
    stop.signal,
  );

  const signal = await sent.promise;

  stop.abort();

  await runClockUntil(ctx.clock, () => signal?.aborted === true, { maxMs: 10_000 });

  const events = await reading;

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'unknown',
      detail: 'the provider guest did not end the request within 5000 ms of the abort',
    },
  ]);
});

test('it ends what a request has out to the provider when its sandbox dies', async () => {
  const ctx = setupTest();
  const sent = Promise.withResolvers<AbortSignal | null | undefined>();
  const died = Promise.withResolvers<void>();
  const guest = ctx.createGuest('conversation');

  const reading = ctx.readEvents(
    {
      profile: ctx.profile,
      send: (_url, init) => {
        sent.resolve(init.signal);

        return new Promise(() => {});
      },
    },
    () =>
      Promise.resolve({
        ...guest,
        spawn: async (command) => {
          const stream = await guest.spawn(command);

          return {
            ...stream,
            messages: new ReadableStream({
              start: async (controller) => {
                await died.promise;

                controller.close();
              },
            }),
          };
        },
      }),
  );

  const signal = await sent.promise;

  died.resolve();

  const events = await reading;

  expect({ events, isCut: signal?.aborted }).toStrictEqual({
    events: [
      {
        kind: 'failed',
        error: 'sandbox',
        detail: 'the provider guest closed its channel before it answered',
      },
    ],
    isCut: true,
  });
});

test('it writes the guest script once for each sandbox, also when a request reaches the old one of a key after its new one', async () => {
  const ctx = setupTest();

  const way = ctx.createProvider(
    'north',
    ['One.', 'Two.', 'Three.', 'Four.', 'Five.'].map((text) => ctx.buildAnswer(text)),
  );

  const readWith = async (guest: RequestGuest) => {
    await ctx.readEvents(way, () => Promise.resolve(guest));

    return ctx.written.length;
  };

  const first = await readWith(ctx.createGuest('conversation', 'first'));
  const again = await readWith(ctx.createGuest('conversation', 'first'));
  const replaced = await readWith(ctx.createGuest('conversation', 'second'));
  const kept = await readWith(ctx.createGuest('conversation', 'second'));
  const late = await readWith(ctx.createGuest('conversation', 'first'));

  expect({ first, again, replaced, kept, late, script: ctx.written[0] }).toStrictEqual({
    first: 1,
    again: 1,
    replaced: 2,
    kept: 2,
    late: 2,
    script: ['/tmp/model-guest.js: the guest script'],
  });
});

test('it writes the guest script again after a write that failed', async () => {
  const ctx = setupTest();
  const way = ctx.createProvider('north', [ctx.buildAnswer('Peas.')]);
  const guest = ctx.createGuest('conversation');

  const [failed] = await ctx.readEvents(way, () =>
    Promise.resolve({ ...guest, copyIn: () => Promise.reject(new Error('the disk is full')) }),
  );

  const [answered] = await ctx.readEvents(way, () => Promise.resolve(guest));

  expect({ failed, answered }).toStrictEqual({
    failed: {
      kind: 'failed',
      error: 'sandbox',
      detail: 'no provider guest started: the disk is full',
      isFree: true,
    },
    answered: { kind: 'text-delta', text: 'Peas.' },
  });
});

test('it fails a request whose sandbox starts no guest within 120 s, and stops the guest that starts late', async () => {
  const ctx = setupTest();
  const guest = ctx.createGuest('conversation');
  const spawning = Promise.withResolvers<void>();
  const late = Promise.withResolvers<ExecStream>();
  const stopped = Promise.withResolvers<void>();

  const reading = ctx.readEvents(ctx.createProvider('north', []), () =>
    Promise.resolve({
      ...guest,
      spawn: () => {
        spawning.resolve();

        return late.promise;
      },
    }),
  );

  await spawning.promise;

  ctx.clock.advance(120_000);

  const events = await reading;
  const stream = await guest.spawn({ argv: [], maxMessageBytes: 1 });

  late.resolve({
    ...stream,
    stop: () => {
      stopped.resolve();

      return stream.stop();
    },
  });

  await stopped.promise;

  expect(events).toStrictEqual([
    {
      kind: 'failed',
      error: 'sandbox',
      detail: 'no provider guest started: the sandbox started no guest within 120000 ms',
      isFree: true,
    },
  ]);
});

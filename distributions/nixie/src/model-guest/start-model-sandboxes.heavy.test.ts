import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  GuestChannel,
  ProviderEvent,
  ProviderProfile,
  SendRequest,
} from '@heynixie/model-provider';
import { CREDENTIAL_STAND_IN, sandboxModelProvider } from '@heynixie/model-provider';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { Sandbox, SandboxAdapter } from '@heynixie/sandbox';
import { TEST_IMAGE, setupTestSandboxes } from '@heynixie/sandbox/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { serveModelBroker } from './serve-model-broker.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { MODEL_GUEST_OWNER, startModelSandboxes } from './start-model-sandboxes.ts';
import { toGuestProfile } from './to-guest-profile.ts';

async function setupTest(send: SendRequest) {
  const folder = await mkdtemp(join(tmpdir(), 'model-guest-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'broker.sock');
  const keyPath = join(folder, 'model-key');

  await Bun.write(keyPath, 'garden-secret-key');

  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://models.example.test/anthropic',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  const broker = await serveModelBroker({
    profile,
    readSecret: () => Bun.file(keyPath).text(),
    send,
    socketPath,
  });

  onTestFinished(broker.stop);

  const sandboxes = await setupTestSandboxes(() => ({ path: socketPath }));

  const created: Sandbox[] = [];

  const adapter: SandboxAdapter = {
    ...sandboxes.adapter,
    create: async (spec) => {
      const sandbox = await sandboxes.adapter.create(spec);

      created.push(sandbox);

      onTestFinished(() => sandbox.destroy());

      return sandbox;
    },
  };

  const clock = createFakeClock();
  const failures: ModelSandboxFailure[] = [];

  onTestFinished(() => {
    expect(failures).toStrictEqual([]);
  });

  const guestEntry = Bun.fileURLToPath(import.meta.resolve('@heynixie/model-provider/guest-main'));

  const built = await Bun.build({ entrypoints: [guestEntry], target: 'bun' });
  const guestBytes = await built.outputs[0]?.arrayBuffer();

  const plan = {
    sandboxes: adapter,
    image: TEST_IMAGE,
    guestScript: new Uint8Array(guestBytes ?? new ArrayBuffer(0)),
    clock,
    idleMs: 60_000,
    onFailure: (failure: ModelSandboxFailure) => failures.push(failure),
  };

  return {
    created,
    sandboxes,
    startModelSandboxes: async () => {
      const models = await startModelSandboxes(plan);

      onTestFinished(models.stop);

      return models;
    },
    readEvents: async (startGuest: () => Promise<GuestChannel>, text: string) => {
      const provider = sandboxModelProvider({
        profile: toGuestProfile(profile),
        clock: systemClock,
        startGuest,
      });

      const request = {
        cacheKey: 'thread-garden',
        system: 'You help with the garden.',
        tools: [],
        messages: [{ role: 'user' as const, text }],
      };

      const events: ProviderEvent[] = [];

      for await (const event of provider.stream(request, new AbortController().signal)) {
        events.push(event);
      }

      return events;
    },
    clock,
    countModelContainers: async () => {
      const listed =
        await Bun.$`docker ps --all --quiet --filter label=nixie.sandbox.owner=${MODEL_GUEST_OWNER}`
          .quiet()
          .text();

      return listed.split('\n').filter((line) => line !== '').length;
    },
    countGuestProcesses: async (sandbox: Sandbox) => {
      const result = await sandbox.exec({
        argv: ['sh', '-c', 'grep -l "model-guest[.]js" /proc/[0-9]*/cmdline 2>/dev/null | wc -l'],
      });

      return Number(new TextDecoder().decode(result.stdout.bytes).trim());
    },
  };
}

test('it streams an answer from a guest in an isolated sandbox, with the key added only by the host broker', async () => {
  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const ctx = await setupTest(api.send);
  const models = await ctx.startModelSandboxes();
  const events = await ctx.readEvents(() => models.startGuest('session-garden'), 'What to plant?');

  expect({
    events,
    requests: api.requests.map((request) => ({
      url: request.url,
      key: request.headers['x-api-key'],
    })),
  }).toMatchObject({
    events: [
      { kind: 'text-delta', text: 'Peas.' },
      { kind: 'answer', stop: 'end', message: { content: [{ type: 'text', text: 'Peas.' }] } },
    ],
    requests: [
      {
        url: 'https://models.example.test/anthropic/v1/messages?beta=true',
        key: 'garden-secret-key',
      },
    ],
  });
});

test('it refuses a guest request with no stand-in, or outside the base path, and sends nothing', async () => {
  const api = buildScriptedFetch([]);

  const ctx = await setupTest(api.send);

  const sandbox = await ctx.sandboxes.create({
    image: TEST_IMAGE,
    owner: 'broker-probe',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: true,
  });

  const route = await sandbox.toolRoute();

  const script = [
    `const a = await fetch('${route?.url ?? ''}/anthropic/v1/messages', { method: 'POST', body: '{}' });`,
    `const b = await fetch('${route?.url ?? ''}/admin', { headers: { 'x-api-key': '${CREDENTIAL_STAND_IN}' } });`,
    'console.log(a.status, b.status);',
  ].join(' ');

  const result = await sandbox.exec({ argv: ['bun', '-e', script] });

  expect({
    statuses: new TextDecoder().decode(result.stdout.bytes).trim(),
    sent: api.requests,
  }).toStrictEqual({
    statuses: '502 502',
    sent: [],
  });
});

test('it runs each request of a session in a fresh guest in the session sandbox, and gives another session its own', async () => {
  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Leeks.' }], stopReason: 'end_turn' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  const ctx = await setupTest(api.send);
  const models = await ctx.startModelSandboxes();

  await ctx.readEvents(() => models.startGuest('session-garden'), 'What to plant?');
  await ctx.readEvents(() => models.startGuest('session-garden'), 'And then?');
  await ctx.readEvents(() => models.startGuest('session-orchard'), 'Which trees?');

  const guestsLeft = await Promise.all(ctx.created.map(ctx.countGuestProcesses));
  const containers = await ctx.countModelContainers();

  expect({ sandboxes: ctx.created.length, guestsLeft, containers }).toStrictEqual({
    sandboxes: 2,
    guestsLeft: [0, 0],
    containers: 2,
  });
});

test('it destroys a session sandbox when the session ends', async () => {
  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const ctx = await setupTest(api.send);
  const models = await ctx.startModelSandboxes();

  await ctx.readEvents(() => models.startGuest('session-garden'), 'What to plant?');
  await models.endSession('session-garden');

  const left = await ctx.countModelContainers();

  expect(left).toBe(0);
});

test('it destroys a session sandbox after it idles, and gives the next request a new one', async () => {
  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Leeks.' }], stopReason: 'end_turn' }),
  ]);

  const ctx = await setupTest(api.send);
  const models = await ctx.startModelSandboxes();

  await ctx.readEvents(() => models.startGuest('session-garden'), 'What to plant?');

  ctx.clock.advance(60_000);

  await waitFor(async () => {
    const left = await ctx.countModelContainers();

    expect(left).toBe(0);
  });

  const events = await ctx.readEvents(() => models.startGuest('session-garden'), 'And then?');

  expect({ sandboxes: ctx.created.length, last: events.at(-1)?.kind }).toStrictEqual({
    sandboxes: 2,
    last: 'answer',
  });
});

test('it removes the model sandboxes a crashed host left when it starts', async () => {
  const api = buildScriptedFetch([]);

  const ctx = await setupTest(api.send);

  await ctx.sandboxes.adapter.create({
    image: TEST_IMAGE,
    owner: MODEL_GUEST_OWNER,
    limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    toolRoute: false,
  });

  const models = await ctx.startModelSandboxes();
  const left = await ctx.countModelContainers();

  expect({ removed: models.removedAtStart, left }).toStrictEqual({
    removed: 1,
    left: 0,
  });
});

test('it streams an answer whose provider stream goes quiet for longer than 10 s', async () => {
  const api = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Beans.' }], stopReason: 'end_turn' }),
  ]);

  const ctx = await setupTest(async (url, init) => {
    const answer = await api.send(url, init);
    const text = await answer.text();

    const split = text.indexOf('\n\n') + 2;

    const body = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        controller.enqueue(new TextEncoder().encode(text.slice(0, split)));

        // the silence itself is the case under test, so it runs on the real clock
        await systemClock.sleep(15_000);

        controller.enqueue(new TextEncoder().encode(text.slice(split)));
        controller.close();
      },
    });

    return new Response(body, { headers: answer.headers });
  });

  const models = await ctx.startModelSandboxes();
  const events = await ctx.readEvents(() => models.startGuest('session-garden'), 'Slowly?');

  expect(events.at(-1)).toMatchObject({ kind: 'answer', stop: 'end' });
}, 45_000);

test('it fails the request when the provider answers with an error, through the same route', async () => {
  const api = buildScriptedFetch([
    {
      kind: 'error',
      status: 401,
      body: {
        type: 'error',
        error: { type: 'authentication_error', message: 'invalid x-api-key' },
      },
    },
  ]);

  const ctx = await setupTest(api.send);
  const models = await ctx.startModelSandboxes();
  const events = await ctx.readEvents(() => models.startGuest('session-garden'), 'Hello?');

  expect(events.at(-1)).toMatchObject({ kind: 'failed', error: 'auth' });
});

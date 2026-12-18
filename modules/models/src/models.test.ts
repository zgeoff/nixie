import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets, withKeys } from '@heynixie/secrets';
import type { Network } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { models } from './models.ts';
import { buildTestProvider } from './test-utils/build-test-provider.ts';
import type { TestProfile } from './test-utils/build-test-provider.ts';
import type { FirstModel, ModelRole, Provider } from './types.ts';

interface SetupOptions {
  readonly providers?: readonly Provider<TestProfile>[];
  readonly first?: FirstModel;
}

async function setupTest(options: SetupOptions = {}) {
  const sent: { readonly url: string; readonly key: string | null }[] = [];

  const network: Network = {
    fetch: (url, init) => {
      sent.push({ url, key: new Headers(init.headers).get('authorization') });

      return Promise.resolve(new Response('ok'));
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const build = (providers: readonly Provider<TestProfile>[]) => {
    const vault = secrets({ send: network.fetch });

    const built = models({
      providers,
      fetch: withKeys(network, vault.keys).fetch,
      ...(options.first === undefined ? {} : { first: options.first }),
    });

    return { vault, built };
  };

  const providers = options.providers ?? [
    buildTestProvider({ id: 'orchard' }),
    buildTestProvider({ id: 'hedge' }),
  ];

  const current = { parts: build(providers) };

  const first = await startTestHost({
    features: [current.parts.built.feature],
    services: [current.parts.vault],
    startMs: 1_000_000,
  });

  const running = { host: first };

  const readRole = (role: ModelRole) =>
    running.host.host.readPorts((wired) => current.parts.built.readRole(wired, role));

  const you = () => running.host.capability();

  return {
    sent,
    clock: first.clock,
    connect: (provider: string, key?: string) =>
      you().act('models.connect', { provider, ...(key === undefined ? {} : { key }) }),
    disconnect: (provider: string) => you().act('models.disconnect', { provider }),
    choose: (input: object) => you().actUnchecked('models.choose', input),
    read: async (modelsOf?: string) => {
      const input = modelsOf === undefined ? {} : { modelsOf };

      const read = await you().act('models.read', input);

      invariant(read.kind === 'done', 'the settings read');

      return read.value;
    },
    readRole,
    send: async (role: ModelRole) => {
      const model = await readRole(role);

      invariant(model.kind === 'set', 'the role runs');

      await model.send(`https://${model.choice.provider}.test/messages`, { method: 'POST' });
    },
    takeKey: () => running.host.runWorker('models.take-key'),
    readPrice: (role: ModelRole, startedAtMs: number) =>
      running.host.host.readPorts((wired) =>
        current.parts.built.priceAnswer(wired, role, {
          usage: {
            inputTokens: 1_000_000,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 100_000,
          },
          source: { provider: 'orchard', api: 'test', model: 'pear-1' },
          startedAtMs,
        }),
      ),

    // All that nixie keeps in the clear or shows, apart from the secret itself.
    readKept: async () => {
      const activity = await you().act('kernel.activity', {});
      const read = await you().act('models.read', {});

      return JSON.stringify([activity, read]);
    },
    restart: async (changed?: readonly Provider<TestProfile>[]) => {
      current.parts = build(changed ?? providers);

      running.host = await running.host.restart(
        [current.parts.built.feature],
        [current.parts.vault],
      );
    },
  };
}

test('it runs each role on its own provider, each with its own key', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'key-leek');
  await ctx.connect('hedge', 'key-marrow');

  await ctx.choose({
    conversation: { provider: 'orchard', model: 'pear-1' },
    task: { provider: 'hedge', model: 'pear-1', effort: 'high' },
  });

  await ctx.send('conversation');
  await ctx.send('task');

  const task = await ctx.readRole('task');

  expect(ctx.sent).toStrictEqual([
    { url: 'https://orchard.test/messages', key: 'Bearer key-leek' },
    { url: 'https://hedge.test/messages', key: 'Bearer key-marrow' },
  ]);

  expect(task).toMatchObject({
    kind: 'set',
    profile: { provider: 'hedge', model: 'pear-1', effort: 'high' },
    contextWindow: 100_000,
    isPriced: true,
  });
});

test('it shows what is connected, what each role runs on, and the models of the provider you ask for', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'key-leek');
  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1' } });

  const read = await ctx.read('hedge');

  expect(read).toStrictEqual({
    providers: [
      {
        id: 'orchard',
        name: 'The orchard',
        state: 'connected',
        connect: 'paste',
        asks: 'a key from the test.',
        account: 'a key you pasted',
        signIn: null,
      },
      {
        id: 'hedge',
        name: 'The hedge',
        state: 'not-connected',
        connect: 'paste',
        asks: 'a key from the test.',
        account: null,
        signIn: null,
      },
    ],
    conversation: {
      provider: 'orchard',
      model: 'pear-1',
      effort: 'medium',
      isChosen: true,
      waitsFor: null,
    },
    task: {
      provider: 'orchard',
      model: 'pear-1',
      effort: 'medium',
      isChosen: false,
      waitsFor: null,
    },
    models: [
      {
        id: 'pear-1',
        name: 'Pear 1',
        contextWindow: 100_000,
        efforts: ['medium', 'high'],
        prices: { input: 2, output: 10 },
      },
    ],
    issues: [],
  });
});

test('it keeps a pasted key out of every record and result', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect('orchard', 'key-leek');
  const kept = await ctx.readKept();

  expect(connected.kind).toBe('done');
  expect(kept).not.toContain('key-leek');
});

test('it waits for a provider you disconnect, says so, and goes on with the new key', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'key-leek');
  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.disconnect('orchard');
  await ctx.restart();

  const waiting = await ctx.readRole('conversation');
  const read = await ctx.read();

  await ctx.connect('orchard', 'key-turnip');
  await ctx.send('conversation');

  expect(waiting).toStrictEqual({ kind: 'waiting', reason: "The orchard isn't connected." });

  expect(read.conversation).toStrictEqual({
    provider: 'orchard',
    model: 'pear-1',
    effort: 'medium',
    isChosen: true,
    waitsFor: "The orchard isn't connected.",
  });

  expect(ctx.sent.map((request) => request.key)).toStrictEqual(['Bearer key-turnip']);
});

test('it waits for a model that its provider no longer offers, and keeps your choice', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'key-leek');
  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.restart([buildTestProvider({ id: 'orchard', models: [] })]);

  const gone = await ctx.readRole('conversation');

  await ctx.restart([]);

  const without = await ctx.readRole('conversation');

  await ctx.restart();

  const back = await ctx.readRole('conversation');

  expect([gone, without, back.kind]).toStrictEqual([
    { kind: 'waiting', reason: 'The orchard no longer offers pear-1.' },
    { kind: 'waiting', reason: 'This nixie no longer has orchard.' },
    'set',
  ]);
});

test('it changes a model and leaves the key alone', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'key-leek');
  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1', effort: 'high' } });
  await ctx.send('conversation');

  const model = await ctx.readRole('conversation');

  expect(model).toMatchObject({ profile: { effort: 'high' } });
  expect(ctx.sent.map((request) => request.key)).toStrictEqual(['Bearer key-leek']);
});

test('it takes the key of the deployment once, and leaves yours and your disconnecting alone', async () => {
  const file = { key: 'key-from-file\n' };

  const ctx = await setupTest({
    first: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      readKey: () => Promise.resolve(file.key),
    },
  });

  const before = await ctx.readRole('conversation');

  await ctx.takeKey();
  await ctx.send('conversation');
  await ctx.connect('orchard', 'key-leek');
  await ctx.restart();
  await ctx.takeKey();
  await ctx.send('conversation');
  await ctx.disconnect('orchard');
  await ctx.takeKey();

  const disconnected = await ctx.readRole('conversation');

  file.key = 'key-rotated';

  await ctx.takeKey();
  await ctx.send('conversation');

  expect([before.kind, disconnected.kind]).toStrictEqual(['waiting', 'waiting']);

  expect(ctx.sent.map((request) => request.key)).toStrictEqual([
    'Bearer key-from-file',
    'Bearer key-leek',
    'Bearer key-rotated',
  ]);
});

test('it runs a provider with nothing to connect, with no key', async () => {
  const ctx = await setupTest({
    providers: [buildTestProvider({ id: 'shed', connect: { kind: 'none' } })],
  });

  await ctx.choose({ conversation: { provider: 'shed', model: 'pear-1' } });
  await ctx.send('conversation');

  const connected = await ctx.connect('shed', 'key-leek');

  expect(ctx.sent).toStrictEqual([{ url: 'https://shed.test/messages', key: null }]);
  expect(connected.kind).toBe('refused');
});

test.each([
  [{ conversation: { provider: 'moat', model: 'pear-1' } }, 'no-provider'],
  [{ conversation: { provider: 'orchard', model: 'plum-9' } }, 'no-model'],
  [{ task: { provider: 'orchard', model: 'pear-1', effort: 'xhigh' } }, 'no-effort'],
])('it refuses the choice %j', async (input, kind) => {
  const ctx = await setupTest();
  const chosen = await ctx.choose(input);

  expect(chosen).toMatchObject({ kind: 'refused', refusal: { kind } });
});

test('it moves tasks back to the model of the conversation', async () => {
  const ctx = await setupTest();

  await ctx.choose({
    conversation: { provider: 'orchard', model: 'pear-1' },
    task: { provider: 'hedge', model: 'pear-1' },
  });

  await ctx.choose({ task: null });

  const read = await ctx.read();

  expect([read.task.provider, read.task.isChosen]).toStrictEqual(['orchard', false]);
});

test('it prices a request, and gives no price when the choice changed while it ran', async () => {
  const ctx = await setupTest();

  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1' } });

  ctx.clock.advance(1000);

  const startedAtMs = 1_001_000;

  const priced = await ctx.readPrice('conversation', startedAtMs);

  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1' } });

  const same = await ctx.readPrice('conversation', startedAtMs);

  ctx.clock.advance(1000);

  await ctx.choose({ conversation: { provider: 'orchard', model: 'pear-1', effort: 'high' } });

  const changed = await ctx.readPrice('conversation', startedAtMs);

  expect([priced, same, changed]).toStrictEqual([3, 3, null]);
});

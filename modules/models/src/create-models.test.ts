import { expect, test } from 'bun:test';
import type { ModelChoice } from '@heynixie/agent';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import type { NetworkPass } from '@heynixie/kernel';
import { createNetworkPass, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import invariant from 'tiny-invariant';
import { createModels } from './create-models.ts';
import type { ModelsOptions } from './create-models.ts';
import { writeProviderEvent } from './providers/write-provider-event.ts';
import { buildTestProvider } from './test-utils/build-test-provider.ts';
import type { TestProfile } from './test-utils/build-test-provider.ts';
import type { AskedFor, ReadModel } from './types.ts';

async function setupTest(options: Partial<ModelsOptions<TestProfile>> = {}) {
  // $3 at the price of each test provider's model.
  const usage = {
    inputTokens: 1_000_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 100_000,
  };

  const sent: { url: string; authorization: string | null }[] = [];
  const lines: string[] = [];

  const network = {
    localOrigins: new Set<string>(),
    fetch: (_pass: NetworkPass, url: string, init: RequestInit = {}) => {
      sent.push({ url, authorization: new Headers(init.headers).get('authorization') });

      return Promise.resolve(new Response('fine'));
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const providers = [buildTestProvider({ id: 'orchard' }), buildTestProvider({ id: 'meadow' })];

  const createParts = (next: Partial<ModelsOptions<TestProfile>>) => ({
    secretsService: secrets.create({ alsoKnown: new Set() }),
    models: createModels({ providers, ...next }),
  });

  let built = createParts(options);

  let testHost = await startTestHost({
    features: [built.models.feature],
    services: [built.secretsService],
    startMs: 1_000_000,
    workers: 'running',
    scrubText: (text) => built.secretsService.scrubText(text),
    log: (kind, fields) => {
      lines.push(JSON.stringify([kind, fields]));
    },
  });

  await waitForQuiet();

  return {
    sent,
    lines,
    act: (operation: string, input: object) => testHost.capability().actByName(operation, input),
    clock: testHost.clock,
    readModel: (
      asked: AskedFor & { inTurn?: { provider: string; model: string; effort: string } },
    ) => testHost.host.writePorts((wired) => built.models.readModel(wired, asked)),
    listTaskModels: () => testHost.host.writePorts((wired) => built.models.listTaskModels(wired)),
    readPrice: (model: Pick<ModelChoice, 'provider' | 'model'>) =>
      testHost.host.writePorts((wired) => built.models.findPrice(wired, model, usage)),

    // Ends a request that a refused key failed, which began just now unless the test says when.
    endRequest: (provider: string, end: { startedSeq?: number; error?: string } = {}) =>
      testHost.write(built.models.feature, async (tx) => {
        const headSeq = await tx.readHeadSeq();

        await built.models.noteRequestEnded(tx.wired, {
          provider,
          startedSeq: end.startedSeq ?? headSeq,
          error: end.error ?? 'auth',
        });
      }),
    readHeadSeq: () => testHost.read(built.models.feature, (tx) => tx.readHeadSeq()),
    check: () => built.models.check.check(),
    readProvider: (provider: string) =>
      testHost.read(built.models.feature, (tx) =>
        tx.db
          .selectFrom('models_providers')
          .select(['action_id', 'connected_by', 'fingerprint', 'origin', 'taken_digest'])
          .where('provider', '=', provider)
          .executeTakeFirstOrThrow(),
      ),

    // Leaves a kept key as an earlier release did when it took the key from a file.
    writeKeyFromFile: async (provider: string, key: string) => {
      await testHost.capability().actByName('models.connect', { provider, key });

      await testHost.write(built.models.feature, async (tx) => {
        await writeProviderEvent(tx, {
          kind: 'models.connected',
          clear: {
            provider,
            by: 'deployment',
            actionID: null,
            fingerprint: '0a1b2c3d',
            origin: `https://${provider}.test`,
          },
        });

        await writeProviderEvent(tx, {
          kind: 'models.key-taken',
          clear: { provider, digest: 'digest-1' },
        });
      });
    },

    send: (model: ReadModel<TestProfile> | null, headers: Record<string, string> = {}) => {
      if (model?.kind !== 'ready') {
        throw new Error('the model waits');
      }

      const sealing = withSecrets(network, built.secretsService.unsealing);

      const places = model.reaches.map((reach) => ({
        origin: reach.origin,
        within: reach.within ?? null,
      }));

      const opened = createNetworkPass(places, new AbortController().signal);

      const forWork = {
        fetch: (url: string, init?: RequestInit) => sealing.fetch(opened.pass, url, init),
        connect: (url: string) => sealing.connect(opened.pass, url),
      };

      return model.send(forWork, `${model.reaches[0]?.origin ?? ''}/v1`, {
        method: 'POST',
        headers,
      });
    },
    markProvidersStale: () =>
      seedStaleProjections(testHost.store, { owner: 'models', name: 'providers' }),
    readProviderProjection: () =>
      testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_projections')
          .select('stale')
          .where('owner', '=', 'models')
          .where('name', '=', 'providers')
          .executeTakeFirstOrThrow(),
      ),
    restart: async (next: Partial<ModelsOptions<TestProfile>>) => {
      built = createParts(next);

      testHost = await testHost.restart([built.models.feature], [built.secretsService]);

      await waitForQuiet();
    },
  };
}

test('it waits for a choice when nothing is chosen or set up', async () => {
  const ctx = await setupTest();

  expect([
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ role: 'task' }),
    await ctx.readModel({ role: 'small' }),
  ]).toStrictEqual([
    { kind: 'waiting', provider: null, reason: 'none-chosen', text: 'No model is chosen yet.' },
    { kind: 'waiting', provider: null, reason: 'none-chosen', text: 'No model is chosen yet.' },
    null,
  ]);
});

test('it runs the conversation and tasks on the first choice of the distribution, once you connect its provider', async () => {
  const choice = { provider: 'orchard', model: 'pear-1', effort: 'high' };

  const ctx = await setupTest({ first: { choice } });
  const connected = await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  invariant('actionID' in connected, 'the provider did not connect');

  const models = [
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ role: 'task' }),
  ];

  expect(models).toStrictEqual(
    models.map(() => ({
      kind: 'ready',
      provider: 'orchard',
      choice,
      model: 'pear-1',
      contextWindow: 100_000,
      connectedSeq: expect.any(Number),
      profile: { provider: 'orchard', model: 'pear-1', effort: 'high' },
      isPriced: true,
      owner: 'models',
      reaches: [{ origin: 'https://orchard.test', coveredBy: connected.actionID }],
      send: expect.any(Function),
    })),
  );
});

test('it runs the first model at its usual effort when it no longer offers the configured effort', async () => {
  const ctx = await setupTest({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'max' } },
  });

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  const model = await ctx.readModel({ role: 'conversation' });

  invariant(model?.kind === 'ready');

  const expected = { provider: 'orchard', model: 'pear-1', effort: 'medium' };

  expect({ choice: model.choice, profile: model.profile }).toStrictEqual({
    choice: expected,
    profile: expected,
  });
});

test('it runs the saved model at medium when its catalog drops high on restart', async () => {
  const ctx = await setupTest();

  const conversation = { provider: 'meadow', model: 'pear-1', effort: 'high' };

  await ctx.act('models.connect', { provider: 'meadow', key: 'meadow-key-2222' });
  await ctx.act('models.choose', { conversation });

  await ctx.restart({
    providers: [
      buildTestProvider({ id: 'orchard' }),
      buildTestProvider({ id: 'meadow', efforts: ['medium'] }),
    ],
  });

  const model = await ctx.readModel({ role: 'conversation' });

  invariant(model?.kind === 'ready');

  const effective = { ...conversation, effort: 'medium' };

  expect({ choice: model.choice, profile: model.profile }).toStrictEqual({
    choice: effective,
    profile: effective,
  });
});

test('it resumes the saved high effort when the catalog offers it again', async () => {
  const ctx = await setupTest();

  const conversation = { provider: 'meadow', model: 'pear-1', effort: 'high' };

  await ctx.act('models.connect', { provider: 'meadow', key: 'meadow-key-2222' });
  await ctx.act('models.choose', { conversation });

  await ctx.restart({
    providers: [
      buildTestProvider({ id: 'orchard' }),
      buildTestProvider({ id: 'meadow', efforts: ['medium'] }),
    ],
  });

  await ctx.readModel({ role: 'conversation' });
  await ctx.restart({});

  const model = await ctx.readModel({ role: 'conversation' });

  invariant(model?.kind === 'ready');

  expect(model.choice).toStrictEqual(conversation);
});

test('it keeps your choice across a restart when the first model no longer offers its configured effort', async () => {
  const ctx = await setupTest();

  const conversation = { provider: 'meadow', model: 'pear-1', effort: 'high' };

  await ctx.act('models.connect', { provider: 'meadow', key: 'meadow-key-2222' });
  await ctx.act('models.choose', { conversation });

  await ctx.restart({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'max' } },
  });

  const model = await ctx.readModel({ role: 'conversation' });

  invariant(model?.kind === 'ready');

  expect(model.choice).toStrictEqual(conversation);
});

test('it runs the conversation, tasks and a named task model each on the model chosen for it, with its own key', async () => {
  const ctx = await setupTest();

  const pear = { model: 'pear-1', effort: 'medium' };

  await ctx.act('models.connect', { provider: 'orchard', key: 'orchard-key-1111' });
  await ctx.act('models.connect', { provider: 'meadow', key: 'meadow-key-2222' });

  await ctx.act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1' },
    task: { provider: 'meadow', model: 'pear-1' },
    taskModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'high' },
        about: 'For long research.',
      },
    },
  });

  const conversation = await ctx.readModel({ role: 'conversation' });
  const task = await ctx.readModel({ role: 'task' });
  const careful = await ctx.readModel({ taskModel: 'careful' });

  for (const model of [conversation, task]) {
    await ctx.send(model);
  }

  expect({
    choices: [conversation, task, careful].map((model) =>
      model?.kind === 'ready' ? model.choice : model,
    ),
    sent: ctx.sent,
    taskModels: await ctx.listTaskModels(),
  }).toStrictEqual({
    choices: [
      { provider: 'orchard', ...pear },
      { provider: 'meadow', ...pear },
      { provider: 'orchard', model: 'pear-1', effort: 'high' },
    ],
    sent: [
      { url: 'https://orchard.test/v1', authorization: 'Bearer orchard-key-1111' },
      { url: 'https://meadow.test/v1', authorization: 'Bearer meadow-key-2222' },
    ],
    taskModels: [{ name: 'careful', about: 'For long research.' }],
  });
});

test('it covers the place of a provider by the action that connected it', async () => {
  const ctx = await setupTest();
  const connected = await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const model = await ctx.readModel({ role: 'conversation' });

  invariant('actionID' in connected && model?.kind === 'ready', 'the provider did not connect');

  expect(model.reaches).toStrictEqual([
    { origin: 'https://orchard.test', coveredBy: connected.actionID },
  ]);
});

test('it keeps a turn on the choice it began with, and puts tasks back on the conversation once their own is cleared', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.connect', { provider: 'meadow', key: 'key-2' });

  await ctx.act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1' },
    task: { provider: 'meadow', model: 'pear-1' },
  });

  const inTurn = { provider: 'meadow', model: 'pear-1', effort: 'high' };

  await ctx.act('models.choose', { task: null });

  const kept = await ctx.readModel({ role: 'task', inTurn });
  const next = await ctx.readModel({ role: 'task' });

  expect([kept?.provider, next?.provider]).toStrictEqual(['meadow', 'orchard']);
});

test('it makes a turn wait once the name of its task model is gone', async () => {
  const ctx = await setupTest();

  const choice = { provider: 'orchard', model: 'pear-1' };

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.choose', { taskModels: { careful: { choice, about: 'For a plan.' } } });
  await ctx.act('models.choose', { taskModels: { careful: null } });

  const read = await ctx.readModel({
    taskModel: 'careful',
    inTurn: { ...choice, effort: 'medium' },
  });

  expect(read).toStrictEqual({
    kind: 'waiting',
    provider: null,
    reason: 'model-gone',
    text: 'There is no model for tasks named careful any more.',
  });
});

test.each([
  {
    name: 'a provider that is not connected',
    choose: { conversation: { provider: 'meadow', model: 'pear-1' } },
    asked: { role: 'conversation' },
    wait: { provider: 'meadow', reason: 'not-connected', text: "The meadow isn't connected." },
  },
  {
    name: 'a task model whose name is gone',
    choose: {},
    asked: { taskModel: 'careful' },
    wait: {
      provider: null,
      reason: 'model-gone',
      text: 'There is no model for tasks named careful any more.',
    },
  },
] as const)('it waits for $name', async (row) => {
  const ctx = await setupTest();

  await ctx.act('models.choose', row.choose);

  const waited = await ctx.readModel(row.asked);

  expect(waited).toStrictEqual({ kind: 'waiting', ...row.wait });
});

test.each([
  {
    name: 'a provider that this release lacks',
    provider: 'meadow',
    model: 'pear-1',
    wait: {
      provider: 'meadow',
      reason: 'provider-gone',
      text: 'This nixie has no provider meadow.',
    },
  },
  {
    name: 'a model that its provider lists no more',
    provider: 'orchard',
    model: 'pear-1',
    wait: { provider: 'orchard', reason: 'model-gone', text: "The orchard doesn't offer pear-1." },
  },
])('it keeps a choice of $name, and waits', async (row) => {
  const ctx = await setupTest();

  await ctx.act('models.choose', { conversation: { provider: row.provider, model: row.model } });
  await ctx.restart({ providers: [buildTestProvider({ id: 'orchard', models: [] })] });

  const waited = await ctx.readModel({ role: 'conversation' });

  expect(waited).toStrictEqual({
    kind: 'waiting',
    ...row.wait,
  });
});

test.each([
  {
    choice: { provider: 'desert', model: 'pear-1' },
    refusal: { kind: 'no-provider', provider: 'desert' },
  },
  {
    choice: { provider: 'orchard', model: 'plum-9' },
    refusal: { kind: 'no-model', name: 'The orchard', model: 'plum-9' },
  },
  {
    choice: { provider: 'orchard', model: 'pear-1', effort: 'max' },
    refusal: { kind: 'no-effort', model: 'Pear 1', effort: 'max', efforts: ['medium', 'high'] },
  },
  {
    choice: { provider: 'orchard', model: 'pear-1', upstream: 'hedge' },
    refusal: { kind: 'no-upstream', model: 'Pear 1' },
  },
])('it refuses a choice with $refusal.kind, and keeps the one before', async (row) => {
  const ctx = await setupTest();
  const refused = await ctx.act('models.choose', { conversation: row.choice });
  const model = await ctx.readModel({ role: 'conversation' });

  expect({
    refusal: refused.kind === 'refused' ? refused.refusal : refused,
    model,
  }).toStrictEqual({
    refusal: row.refusal,
    model: expect.objectContaining({ reason: 'none-chosen' }),
  });
});

test('it takes no name for a task model that is more than one word', async () => {
  const ctx = await setupTest();

  const result = await ctx.act('models.choose', {
    taskModels: {
      'Deep Work': { choice: { provider: 'orchard', model: 'pear-1' }, about: 'For research.' },
    },
  });

  expect(result.kind).toBe('invalid');
});

test('it turns tool loading off for a model pinned to one upstream', async () => {
  const ctx = await setupTest({
    providers: [
      buildTestProvider({
        id: 'orchard',
        models: [
          {
            id: 'pear-1',
            name: 'Pear 1',
            contextWindow: 1000,
            efforts: ['high'],
            prices: null,
            canLoadTools: true,
          },
        ],
        canPinUpstream: true,
      }),
    ],
  });

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  await ctx.act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1', upstream: 'hedge' },
    task: { provider: 'orchard', model: 'pear-1' },
  });

  const models = [
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ role: 'task' }),
  ];

  expect(
    models.map((model) => (model?.kind === 'ready' ? model.canLoadTools : null)),
  ).toStrictEqual([false, true]);
});

test('it runs a provider that no longer needs a key after its old key was refused', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'sample' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.endRequest('orchard');

  await ctx.restart({
    providers: [buildTestProvider({ id: 'orchard', connect: { kind: 'none' } })],
  });

  const model = await ctx.readModel({ role: 'conversation' });

  expect(model?.kind).toBe('ready');
});

test('it records no key refusal for a provider that takes no key', async () => {
  const ctx = await setupTest({
    providers: [buildTestProvider({ id: 'orchard', connect: { kind: 'none' } })],
  });

  const before = await ctx.readHeadSeq();

  await ctx.endRequest('orchard');

  const after = await ctx.readHeadSeq();

  expect(after).toBe(before);
});

test('it makes a refused key wait for an hour, or until the provider is connected again', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.endRequest('orchard');

  const refused = await ctx.readModel({ role: 'conversation' });

  ctx.clock.advance(60 * 60_000);

  const later = await ctx.readModel({ role: 'conversation' });

  await ctx.endRequest('orchard');

  const again = await ctx.readModel({ role: 'conversation' });

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-2' });

  const connected = await ctx.readModel({ role: 'conversation' });

  await ctx.send(connected);

  expect({
    refused,
    kinds: [later?.kind, again?.kind, connected?.kind],
    sent: ctx.sent.map((request) => request.authorization),
  }).toStrictEqual({
    refused: {
      kind: 'waiting',
      provider: 'orchard',
      reason: 'key-refused',
      text: 'The orchard refused its key.',
    },
    kinds: ['ready', 'waiting', 'ready'],
    sent: ['Bearer key-2'],
  });
});

test('it marks nothing for a request that began before the key was replaced, or that failed for another reason', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const startedSeq = await ctx.readHeadSeq();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-2' });
  await ctx.endRequest('orchard', { startedSeq });
  await ctx.endRequest('orchard', { error: 'model_not_found' });

  const model = await ctx.readModel({ role: 'conversation' });

  expect(model?.kind).toBe('ready');
});

test('it tells two providers with the same model name apart in a refusal', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.connect', { provider: 'meadow', key: 'key-2' });

  await ctx.act('models.choose', {
    conversation: { provider: 'orchard', model: 'pear-1' },
    task: { provider: 'meadow', model: 'pear-1' },
  });

  await ctx.endRequest('meadow');

  const kinds = [
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ role: 'task' }),
  ].map((model) => model?.kind);

  expect(kinds).toStrictEqual(['ready', 'waiting']);
});

test('it sends a replaced key with the next request, also from a step that read its model before', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const model = await ctx.readModel({ role: 'conversation' });

  await ctx.send(model);
  await ctx.act('models.connect', { provider: 'orchard', key: 'key-2' });
  await ctx.send(model);

  expect(ctx.sent.map((request) => request.authorization)).toStrictEqual([
    'Bearer key-1',
    'Bearer key-2',
  ]);
});

test('it tells where in the log the provider was last connected', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const first = await ctx.readModel({ role: 'conversation' });
  const betweenSeq = await ctx.readHeadSeq();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-2' });

  const second = await ctx.readModel({ role: 'conversation' });

  const seqs = [first, second].map((model) =>
    model?.kind === 'ready' ? model.connectedSeq : undefined,
  );

  expect(seqs).toStrictEqual([
    expect.toBeWithin(1, betweenSeq),
    expect.toBeWithin(betweenSeq + 1, Infinity),
  ]);
});

test('it waits once a provider is disconnected, and keeps the choice', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const ready = await ctx.readModel({ role: 'conversation' });

  await ctx.act('models.disconnect', { provider: 'orchard' });

  const late = await ctx.send(ready);

  expect({ late: late.status, model: await ctx.readModel({ role: 'conversation' }) }).toStrictEqual(
    {
      late: 401,
      model: {
        kind: 'waiting',
        provider: 'orchard',
        reason: 'not-connected',
        text: "The orchard isn't connected.",
      },
    },
  );
});

test('#readStoredFingerprint reads a new fingerprint once the key is replaced', async () => {
  const ctx = await setupTest();

  const readFingerprint = async () => {
    const read = await ctx.act('models.read', {});

    return /"fingerprint":"(?<print>[0-9a-f]{8})"/u.exec(JSON.stringify(read))?.groups?.['print'];
  };

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  const first = await readFingerprint();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-2' });

  const second = await readFingerprint();

  expect([first, second]).toStrictEqual([expect.any(String), expect.any(String)]);
  expect(second).not.toBe(first);
});

test('it shows no last day for a key that you connected without one', async () => {
  const ctx = await setupTest({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'high' } },
  });

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  const read = await ctx.act('models.read', {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect(read.value).toStrictEqual({
    providers: [
      expect.objectContaining({ id: 'orchard', state: 'connected', lastDay: null }),
      expect.objectContaining({ id: 'meadow', state: 'not-connected', lastDay: null }),
    ],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'high' },
      waiting: null,
    },
    task: { choice: null, waiting: null },
    small: null,
    taskModels: {},
    agentModels: {},
    contextWindows: { conversation: null, task: null },
    copies: null,
    issues: [],
  });
});

test('it uses the key an earlier release kept for a built-in provider after rebuilding the projection', async () => {
  const provider = 'openai-key';
  const options = { providers: [buildTestProvider({ id: provider })] };

  const ctx = await setupTest(options);

  await ctx.writeKeyFromFile(provider, 'file-key');
  await ctx.act('models.choose', { conversation: { provider, model: 'pear-1' } });
  await ctx.markProvidersStale();

  const beforeRestart = await ctx.readProviderProjection();

  await ctx.restart(options);

  const afterRestart = await ctx.readProviderProjection();
  const connection = await ctx.readProvider(provider);
  const stored = await ctx.readModel({ role: 'conversation' });

  await ctx.send(stored);
  await ctx.act('models.connect', { provider, key: 'pasted-key' });

  const pasted = await ctx.readModel({ role: 'conversation' });

  await ctx.send(pasted);

  expect({ beforeRestart, afterRestart, connection, sent: ctx.sent }).toStrictEqual({
    beforeRestart: { stale: 1 },
    afterRestart: { stale: 0 },
    connection: {
      action_id: null,
      connected_by: 'deployment',
      fingerprint: '0a1b2c3d',
      origin: 'https://openai-key.test',
      taken_digest: 'digest-1',
    },
    sent: [
      { url: 'https://openai-key.test/v1', authorization: 'Bearer file-key' },
      { url: 'https://openai-key.test/v1', authorization: 'Bearer pasted-key' },
    ],
  });
});

test('it sends no stand-in for a key to a provider that takes none', async () => {
  const ctx = await setupTest({
    providers: [buildTestProvider({ id: 'home', connect: { kind: 'none' } })],
    first: { choice: { provider: 'home', model: 'pear-1', effort: 'high' } },
  });

  const model = await ctx.readModel({ role: 'conversation' });

  await ctx.send(model, { authorization: `Bearer ${CREDENTIAL_STAND_IN}` });

  expect(ctx.sent).toStrictEqual([{ url: 'https://home.test/v1', authorization: null }]);
});

test('it keeps a provider that you disconnected apart from the first choice across a restart', async () => {
  const first = { choice: { provider: 'orchard', model: 'pear-1', effort: 'high' } };

  const ctx = await setupTest({ first });

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.disconnect', { provider: 'orchard' });
  await ctx.restart({ first });

  const model = await ctx.readModel({ role: 'conversation' });

  expect(model).toStrictEqual({
    kind: 'waiting',
    provider: 'orchard',
    reason: 'not-connected',
    text: "The orchard isn't connected.",
  });
});

test('it finds no price for a model whose provider sets none, and the price of the same model elsewhere', async () => {
  const ctx = await setupTest({
    providers: [
      buildTestProvider({
        id: 'orchard',
        models: [
          { id: 'pear-1', name: 'Pear 1', contextWindow: 1000, efforts: ['high'], prices: null },
        ],
      }),
      buildTestProvider({ id: 'meadow' }),
    ],
  });

  const orchard = await ctx.readPrice({ provider: 'orchard', model: 'pear-1' });
  const meadow = await ctx.readPrice({ provider: 'meadow', model: 'pear-1' });

  expect({ orchard, meadow }).toStrictEqual({ orchard: null, meadow: 3 });
});

test('it reads the selectable models and the task run limits that the config sets into their typed shape', async () => {
  const ctx = await setupTest();

  const choice = { provider: 'orchard', model: 'pear-1' };

  await ctx.act('models.choose', {
    taskModels: {
      quick: { choice, about: 'For a short look.' },
      careful: { choice, about: 'For long research.' },
    },
  });

  await ctx.act('models.choose', { taskModels: { quick: null } });

  const taskModels = await ctx.listTaskModels();

  expect(taskModels).toStrictEqual([{ name: 'careful', about: 'For long research.' }]);
});

test("it holds a request to the smaller of the window you set and the model's own, tasks and named task models on theirs", async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  const choice = { provider: 'orchard', model: 'pear-1' };

  await ctx.act('models.choose', {
    conversation: choice,
    small: choice,
    taskModels: { careful: { choice, about: 'For long research.' } },
    agentModels: { swift: { choice, about: 'For short replies.' } },
    contextWindows: { conversation: 300_000, task: 60_000 },
  });

  const models = [
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ role: 'task' }),
    await ctx.readModel({ taskModel: 'careful' }),
    await ctx.readModel({ agentModel: 'swift' }),
    await ctx.readModel({ role: 'small' }),
  ];

  expect(
    models.map((model) => (model?.kind === 'ready' ? model.contextWindow : model)),
  ).toStrictEqual([100_000, 60_000, 60_000, 100_000, 100_000]);
});

test('it keeps the concrete model for a turn after you remove its named agent choice', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });

  const choice = { provider: 'orchard', model: 'pear-1', effort: 'high' };
  const agentModel = 'steady';

  await ctx.act('models.choose', {
    agentModels: { [agentModel]: { choice, about: 'For detailed checks.' } },
  });

  const started = await ctx.readModel({ agentModel });

  invariant(started?.kind === 'ready', 'the turn has a model');

  await ctx.act('models.choose', { agentModels: { [agentModel]: null } });
  await ctx.restart({});

  const continued = await ctx.readModel({ agentModel, inTurn: started.choice });
  const next = await ctx.readModel({ agentModel });

  expect([continued?.kind === 'ready' ? continued.choice : continued, next]).toStrictEqual([
    choice,
    {
      kind: 'waiting',
      provider: null,
      reason: 'model-gone',
      text: 'The model named steady was removed. Choose a model that is still available.',
    },
  ]);
});

test('it reads a changed window for a turn that has begun, and gives the whole one back', async () => {
  const ctx = await setupTest();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });

  const inTurn = { provider: 'orchard', model: 'pear-1', effort: 'medium' };

  await ctx.act('models.choose', { contextWindows: { conversation: 50_000 } });

  const smaller = await ctx.readModel({ role: 'conversation', inTurn });

  await ctx.act('models.choose', { contextWindows: { conversation: null } });

  const whole = await ctx.readModel({ role: 'conversation', inTurn });

  expect(
    [smaller, whole].map((model) => (model?.kind === 'ready' ? model.contextWindow : model)),
  ).toStrictEqual([50_000, 100_000]);
});

test('it takes no window of nothing', async () => {
  const ctx = await setupTest();
  const result = await ctx.act('models.choose', { contextWindows: { task: 0 } });

  expect(result.kind).toBe('invalid');
});

test("it keeps following the distribution's model when you set a window alone", async () => {
  const ctx = await setupTest({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'high' } },
  });

  await ctx.act('models.choose', { contextWindows: { task: 60_000 } });

  await ctx.restart({
    first: { choice: { provider: 'meadow', model: 'pear-1', effort: 'high' } },
  });

  const model = await ctx.readModel({ role: 'conversation' });

  expect(model?.provider).toBe('meadow');
});

test('it refuses two providers with one ID', () => {
  expect(() =>
    createModels({
      providers: [buildTestProvider({ id: 'home' }), buildTestProvider({ id: 'home' })],
    }),
  ).toThrow(/an ID of its own/u);
});

test('it says how each plan that you connected stands, and nothing of a key', async () => {
  const plans = {
    providers: [
      buildTestProvider({ id: 'orchard', isPlan: true }),
      buildTestProvider({ id: 'meadow' }),
    ],
  };

  const ctx = await setupTest(plans);
  const none = await ctx.check();

  await ctx.act('models.connect', { provider: 'orchard', key: 'key-1' });
  await ctx.act('models.connect', { provider: 'meadow', key: 'key-2' });

  await waitForQuiet();

  const signedIn = await ctx.check();

  await ctx.endRequest('orchard');

  await waitForQuiet();

  expect([none, signedIn, await ctx.check()]).toStrictEqual([
    { isReady: true, note: 'No plan is signed in.' },
    { isReady: true, note: 'The orchard: signed in.' },
    { isReady: true, note: 'The orchard: needs a new sign-in.' },
  ]);
});

import { expect, test } from 'bun:test';
import type { ModelChoice, PricedRequest } from '@heynixie/agent';
import type { NetworkPass } from '@heynixie/kernel';
import { createNetworkPass, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import invariant from 'tiny-invariant';
import { createModels } from './create-models.ts';
import type { ModelsOptions } from './create-models.ts';
import { buildTestProvider } from './test-utils/build-test-provider.ts';
import type { TestProfile } from './test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from './test-utils/empty-model-inspection.ts';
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

  const network = {
    localOrigins: new Set<string>(),
    fetch: (_pass: NetworkPass, url: string, init: RequestInit = {}) => {
      sent.push({ url, authorization: new Headers(init.headers).get('authorization') });

      return Promise.resolve(new Response('fine'));
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const providers = [buildTestProvider({ id: 'orchard' }), buildTestProvider({ id: 'meadow' })];

  const createParts = (next: Partial<ModelsOptions<TestProfile>>) => {
    const models = createModels({ providers, ...next });

    return {
      secretsService: secrets.create({ alsoKnown: new Set() }),
      models,
      feature: models.withInspection(EMPTY_MODEL_INSPECTION),
      agentModel: models.buildAgentModel({
        readSandboxHost: () => ({ isReady: true }),
        alsoWakesOn: [],
        log: () => {},
      }),
    };
  };

  let built = createParts(options);

  let testHost = await startTestHost({
    features: [built.feature],
    services: [built.secretsService],
    startMs: 1_000_000,
    workers: 'running',
    scrubText: (text) => built.secretsService.scrubText(text),
    log: () => {},
  });

  await waitForQuiet();

  const accounts = new Map<string, string>();

  const account = (provider: string) => {
    const connectionID = accounts.get(provider);

    invariant(connectionID !== undefined);

    return connectionID;
  };

  const connect = async (provider: string, key: string) => {
    const result = await testHost
      .capability()
      .act('models.connect', { provider, key, label: provider });

    invariant(result.kind === 'done', result.kind);

    const connectionID = result.value.connectionID;

    accounts.set(provider, connectionID);

    return testHost.capability().act('models.allow', { connectionID, purpose: 'conversation' });
  };

  return {
    connect,
    account,
    conversationScope: (provider: string) => ({
      input: {
        connectionID: account(provider),
        model: 'pear-1',
        provider,
        purpose: 'conversation',
      },
      uses: [
        { type: 'models.connection', id: account(provider) },
        { type: 'models.permission', id: expect.any(String) },
      ],
    }),
    rotate: (provider: string, key: string) =>
      testHost.capability().act('models.replace', {
        connectionID: account(provider),
        expectedRevision: 1,
        sameAccount: true,
        key,
      }),
    sent,
    act: (operation: string, input: object) => testHost.capability().actByName(operation, input),
    readConnectionRulings: () => testHost.readKindPayloads('kernel.action-ruled'),
    clock: testHost.clock,
    readModel: (
      asked: AskedFor & { inTurn?: { provider: string; model: string; effort: string } },
    ) => testHost.host.writePorts((wired) => built.models.readModel(wired, asked)),
    readPrice: (model: Pick<ModelChoice, 'provider' | 'model'>) =>
      testHost.host.writePorts((wired) => built.models.findPrice(wired, model, usage)),

    // Ends a request that a refused key failed, which began just now unless the test says when.
    endRequest: (
      provider: string,
      end: { startedSeq?: number; error?: PricedRequest['error'] } = {},
    ) =>
      testHost.write(built.feature, async (tx) => {
        const headSeq = await tx.readHeadSeq();

        const notePriced = built.agentModel.onRequestPriced;

        invariant(notePriced !== undefined);

        await notePriced(tx.wired, {
          feature: 'conversation',
          purpose: 'turn',
          threadID: 'thread-1',
          turnID: 'turn-1',
          requestID: 'request-1',
          startedAtMs: tx.nowMs,
          provider,
          ...(accounts.has(provider) ? { connectionID: account(provider) } : {}),
          model: 'pear-1',
          startedSeq: end.startedSeq ?? headSeq,
          error: end.error === undefined ? 'auth' : end.error,
          usage: null,
          isFree: true,
        });
      }),
    readHeadSeq: () => testHost.read(built.feature, (tx) => tx.readHeadSeq()),
    check: () =>
      built.models.check.check(new AbortController().signal, (port) =>
        testHost.host.readPorts(port),
      ),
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
    restart: async (next: Partial<ModelsOptions<TestProfile>>) => {
      built = createParts(next);

      testHost = await testHost.restart([built.feature], [built.secretsService]);

      await waitForQuiet();
    },
  };
}

test('it connects and replaces no key whose last day is over, and takes one that ends today', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'pear-key-one');

  ctx.clock.advance(Date.UTC(2031, 2, 4, 12) - ctx.clock.now());

  const connect = (lastDay: string) =>
    ctx.act('models.connect', {
      provider: 'meadow',
      label: 'Grove',
      key: 'pear-key-two',
      lastDay,
    });

  const replaced = await ctx.act('models.replace', {
    connectionID: ctx.account('orchard'),
    expectedRevision: 1,
    sameAccount: true,
    key: 'pear-key-two',
    lastDay: '2031-03-03',
  });

  const past = await connect('2031-03-03');
  const today = await connect('2031-03-04');

  const refused = {
    kind: 'invalid',
    issues: [{ path: ['lastDay'], message: expect.stringContaining('is over') }],
  };

  expect([replaced, past, today]).toMatchObject([refused, refused, { kind: 'done' }]);
});

test('it waits for a choice when nothing is chosen or set up', async () => {
  const ctx = await setupTest();

  expect([
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ role: 'small' }),
  ]).toStrictEqual([{ kind: 'waiting', provider: null, text: 'No model is chosen yet.' }, null]);
});

test('it uses the conversation model once you select its permitted account', async () => {
  const choice = { provider: 'orchard', model: 'pear-1', effort: 'high' };

  const ctx = await setupTest({ first: { choice } });
  const connected = await ctx.connect('orchard', 'garden-key-1');

  invariant('actionID' in connected, 'the provider did not connect');

  await ctx.act('models.choose', {
    conversation: { ...choice, connectionID: ctx.account('orchard') },
  });

  const models = [await ctx.readModel({ role: 'conversation' })];

  expect(models).toStrictEqual(
    models.map(() => ({
      kind: 'ready',
      provider: 'orchard',
      choice: {
        ...choice,
        connectionID: ctx.account('orchard'),
        grantID: expect.any(String),
        accountPurpose: 'conversation',
        priceBasis: '{"input":2,"output":10}',
      },
      model: 'pear-1',
      contextWindow: 100_000,
      connectedSeq: expect.any(Number),
      profile: { provider: 'orchard', model: 'pear-1', effort: 'high' },
      owner: 'models',
      reaches: [
        {
          origin: 'https://orchard.test',
          coveredBy: connected.actionID,
          scope: ctx.conversationScope('orchard'),
        },
      ],
      send: expect.any(Function),
    })),
  );
});

test('it runs the first model at its usual effort when it no longer offers the configured effort', async () => {
  const ctx = await setupTest({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'max' } },
  });

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.restart({
    first: {
      choice: {
        provider: 'orchard',
        model: 'pear-1',
        effort: 'max',
        connectionID: ctx.account('orchard'),
      },
    },
  });

  const model = await ctx.readModel({ role: 'conversation' });

  invariant(model?.kind === 'ready');

  const expected = { provider: 'orchard', model: 'pear-1', effort: 'medium' };

  expect({ choice: model.choice, profile: model.profile }).toStrictEqual({
    choice: {
      ...expected,
      connectionID: ctx.account('orchard'),
      grantID: expect.any(String),
      accountPurpose: 'conversation',
      priceBasis: '{"input":2,"output":10}',
    },
    profile: expected,
  });
});

test('it runs the saved model at medium when its catalog drops high on restart', async () => {
  const ctx = await setupTest();

  const conversation = { provider: 'meadow', model: 'pear-1', effort: 'high' };

  await ctx.connect('meadow', 'meadow-key-2222');

  await ctx.act('models.choose', {
    conversation: { ...conversation, connectionID: ctx.account(conversation.provider) },
  });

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
    choice: {
      ...effective,
      connectionID: ctx.account('meadow'),
      grantID: expect.any(String),
      accountPurpose: 'conversation',
      priceBasis: '{"input":2,"output":10}',
    },
    profile: effective,
  });
});

test('it resumes the saved high effort when the catalog offers it again', async () => {
  const ctx = await setupTest();

  const conversation = { provider: 'meadow', model: 'pear-1', effort: 'high' };

  await ctx.connect('meadow', 'meadow-key-2222');

  await ctx.act('models.choose', {
    conversation: { ...conversation, connectionID: ctx.account(conversation.provider) },
  });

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

  expect(model.choice).toStrictEqual({
    ...conversation,
    connectionID: ctx.account(conversation.provider),
    grantID: expect.any(String),
    accountPurpose: 'conversation',
    priceBasis: '{"input":2,"output":10}',
  });
});

test('it keeps your choice across a restart when the first model no longer offers its configured effort', async () => {
  const ctx = await setupTest();

  const conversation = { provider: 'meadow', model: 'pear-1', effort: 'high' };

  await ctx.connect('meadow', 'meadow-key-2222');

  await ctx.act('models.choose', {
    conversation: { ...conversation, connectionID: ctx.account(conversation.provider) },
  });

  await ctx.restart({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'max' } },
  });

  const model = await ctx.readModel({ role: 'conversation' });

  invariant(model?.kind === 'ready');

  expect(model.choice).toStrictEqual({
    ...conversation,
    connectionID: ctx.account(conversation.provider),
    grantID: expect.any(String),
    accountPurpose: 'conversation',
    priceBasis: '{"input":2,"output":10}',
  });
});

test('it covers the place of a provider by the action that allowed the use', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
  });

  const model = await ctx.readModel({ role: 'conversation' });

  invariant('actionID' in connected && model?.kind === 'ready', 'the provider did not connect');

  expect(model.reaches).toStrictEqual([
    {
      origin: 'https://orchard.test',
      coveredBy: connected.actionID,
      scope: ctx.conversationScope('orchard'),
    },
  ]);
});

test.each([
  {
    name: 'a provider that is not connected',
    choose: { conversation: { provider: 'meadow', model: 'pear-1' } },
    asked: { role: 'conversation' },
    wait: { provider: 'meadow', text: 'Choose an account for The meadow.' },
  },
  {
    name: 'an agent model whose name is gone',
    choose: {},
    asked: { agentModel: 'careful' },
    wait: {
      provider: null,
      text: 'The model named careful was removed. Choose a model that is still available.',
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
      text: 'This nixie has no provider meadow.',
    },
  },
  {
    name: 'a model that its provider lists no more',
    provider: 'orchard',
    model: 'pear-1',
    wait: { provider: 'orchard', text: "The orchard doesn't offer pear-1." },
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
    model: expect.objectContaining({ text: 'No model is chosen yet.' }),
  });
});

test('it takes no name for an agent model that is more than one word', async () => {
  const ctx = await setupTest();

  const result = await ctx.act('models.choose', {
    agentModels: {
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

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: {
      connectionID: ctx.account('orchard'),
      provider: 'orchard',
      model: 'pear-1',
      upstream: 'hedge',
    },
    agentModels: {
      standard: {
        choice: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
        about: 'Standard model.',
      },
    },
  });

  const models = [
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ agentModel: 'standard' }),
  ];

  expect(
    models.map((model) => (model?.kind === 'ready' ? model.canLoadTools : null)),
  ).toStrictEqual([false, true]);
});

test('it runs a provider that no longer needs a key after its old key was refused', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'sample-token');
  await ctx.act('models.choose', { conversation: { provider: 'orchard', model: 'pear-1' } });
  await ctx.endRequest('orchard');

  await ctx.restart({
    providers: [buildTestProvider({ id: 'orchard', connect: { kind: 'none' } })],
  });

  const model = await ctx.readModel({ role: 'conversation' });

  expect(model?.kind).toBe('ready');
});

test('it names the credential to paste, and none for a provider that takes no key', async () => {
  const ctx = await setupTest({
    providers: [
      buildTestProvider({ id: 'orchard' }),
      buildTestProvider({ id: 'meadow', connect: { kind: 'none' } }),
    ],
  });

  const read = await ctx.act('models.read', {});

  expect(read).toMatchObject({
    value: {
      providers: [
        { id: 'orchard', credentialName: 'garden key' },
        { id: 'meadow', credentialName: null },
      ],
    },
  });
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

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
  });

  await ctx.endRequest('orchard');

  const refused = await ctx.readModel({ role: 'conversation' });

  ctx.clock.advance(60 * 60_000);

  const later = await ctx.readModel({ role: 'conversation' });

  await ctx.endRequest('orchard');

  const again = await ctx.readModel({ role: 'conversation' });

  await ctx.rotate('orchard', 'garden-key-2');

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
      text: 'The provider refused this key. Check the account.',
    },
    kinds: ['ready', 'waiting', 'ready'],
    sent: ['Bearer garden-key-2'],
  });
});

test('it marks nothing for a request that began before the key was replaced, or that failed for another reason', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
  });

  const startedSeq = await ctx.readHeadSeq();

  await ctx.rotate('orchard', 'garden-key-2');
  await ctx.endRequest('orchard', { startedSeq });
  await ctx.endRequest('orchard', { error: 'model_not_found' });

  const model = await ctx.readModel({ role: 'conversation' });

  expect(model?.kind).toBe('ready');
});

test('it reports a refused key until a request with it works, past the hourly retry', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');

  const connectionID = ctx.account('orchard');

  await ctx.endRequest('orchard');

  ctx.clock.advance(2 * 60 * 60_000);

  const later = await ctx.check();

  await ctx.endRequest('orchard', { error: null });

  expect({ later, worked: await ctx.check() }).toMatchObject({
    later: {
      isReady: false,
      issues: [
        { key: connectionID, text: expect.stringContaining('refused its key'), needsUser: true },
      ],
    },
    worked: { isReady: true },
  });
});

test('it keeps a refusal on the original account when a second account at that provider succeeds', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'morning-oak-leaf');

  const first = ctx.account('orchard');

  await ctx.endRequest('orchard');
  await ctx.connect('orchard', 'evening-oak-leaf');
  await ctx.endRequest('orchard', { error: null });

  const report = await ctx.check();

  expect(report).toStrictEqual({
    isReady: false,
    issues: [{ key: first, text: 'The orchard refused its key.', needsUser: true }],
  });
});

test('it tells two providers with the same model name apart in a refusal', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');
  await ctx.connect('meadow', 'garden-key-2');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
    agentModels: {
      alternative: {
        choice: { connectionID: ctx.account('meadow'), provider: 'meadow', model: 'pear-1' },
        about: 'Alternative model.',
      },
    },
  });

  await ctx.endRequest('meadow');

  const kinds = [
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ agentModel: 'alternative' }),
  ].map((model) => model?.kind);

  expect(kinds).toStrictEqual(['ready', 'waiting']);
});

test('it sends a replaced key with the next request, also from a step that read its model before', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
  });

  const model = await ctx.readModel({ role: 'conversation' });

  await ctx.send(model);
  await ctx.rotate('orchard', 'garden-key-2');
  await ctx.send(model);

  expect(ctx.sent.map((request) => request.authorization)).toStrictEqual([
    'Bearer garden-key-1',
    'Bearer garden-key-2',
  ]);
});

test('it tells where in the log the provider was last connected', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
  });

  const first = await ctx.readModel({ role: 'conversation' });
  const betweenSeq = await ctx.readHeadSeq();

  await ctx.rotate('orchard', 'garden-key-2');

  const second = await ctx.readModel({ role: 'conversation' });

  const seqs = [first, second].map((model) =>
    model?.kind === 'ready' ? model.connectedSeq : undefined,
  );

  expect(seqs).toStrictEqual([
    expect.toBeWithin(1, betweenSeq),
    expect.toBeWithin(betweenSeq + 1, Infinity),
  ]);
});

test('it tells you to interrupt a turn whose original permission ended even after you allow a new one', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'cherry-lantern-mint');

  const connectionID = ctx.account('orchard');

  await ctx.act('models.choose', {
    conversation: { connectionID, provider: 'orchard', model: 'pear-1' },
  });

  const started = await ctx.readModel({ role: 'conversation' });

  invariant(started?.kind === 'ready');

  await ctx.act('models.revoke', { connectionID, purpose: 'conversation' });
  await ctx.act('models.allow', { connectionID, purpose: 'conversation' });
  await ctx.restart({});

  const waiting = await ctx.readModel({ role: 'conversation', inTurn: started.choice });
  const next = await ctx.readModel({ role: 'conversation' });

  expect(waiting).toMatchObject({
    kind: 'waiting',
    requiresNewTurn: true,
    text: expect.stringContaining('Interrupt'),
  });

  expect(next).toMatchObject({ kind: 'ready', choice: { connectionID } });
});

test('it waits once a provider is disconnected, and keeps the choice', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
  });

  const ready = await ctx.readModel({ role: 'conversation' });

  await ctx.act('models.disconnect', { connectionID: ctx.account('orchard') });

  const late = await ctx.send(ready);

  expect({ late: late.status, model: await ctx.readModel({ role: 'conversation' }) }).toStrictEqual(
    {
      late: 401,
      model: {
        kind: 'waiting',
        provider: 'orchard',
        text: 'Choose an existing account.',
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

  await ctx.connect('orchard', 'garden-key-1');

  const first = await readFingerprint();

  await ctx.rotate('orchard', 'garden-key-2');

  const second = await readFingerprint();

  expect([first, second]).toStrictEqual([expect.any(String), expect.any(String)]);
  expect(second).not.toBe(first);
});

test('it shows no last day for a key that you connected without one', async () => {
  const ctx = await setupTest({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'high' } },
  });

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: {
      connectionID: ctx.account('orchard'),
      provider: 'orchard',
      model: 'pear-1',
      effort: 'high',
    },
  });

  const read = await ctx.act('models.read', {});

  invariant(read.kind === 'done', `the read ended ${read.kind}`);

  expect(read.value).toStrictEqual({
    providers: [
      expect.objectContaining({ id: 'orchard' }),
      expect.objectContaining({ id: 'meadow' }),
    ],
    connections: [
      expect.objectContaining({ provider: 'orchard', state: 'connected', lastDay: null }),
    ],
    conversation: {
      choice: {
        connectionID: ctx.account('orchard'),
        provider: 'orchard',
        model: 'pear-1',
        effort: 'high',
      },
      waiting: null,
    },
    small: null,
    agentModels: {},
    contextWindows: { conversation: null },
    copies: null,
    issues: [],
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

  await ctx.connect('orchard', 'garden-key-1');
  await ctx.act('models.disconnect', { connectionID: ctx.account('orchard') });
  await ctx.restart({ first });

  const model = await ctx.readModel({ role: 'conversation' });

  expect(model).toStrictEqual({
    kind: 'waiting',
    provider: 'orchard',
    text: 'Choose an account for The orchard.',
  });
});

test('it keeps the original token prices across a retry and uses the new prices on a fresh turn', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'fern-rain-rose');

  const setPrice = (input: number) =>
    ctx.act('models.set-model', {
      provider: 'orchard',
      id: 'pine',
      model: { contextWindow: 100_000, efforts: ['medium'], prices: { input, output: 10 } },
    });

  await setPrice(3);

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pine' },
  });

  const first = await ctx.readModel({ role: 'conversation' });

  invariant(first?.kind === 'ready');

  await setPrice(8);

  await ctx.restart({});

  const retry = await ctx.readModel({ role: 'conversation', inTurn: first.choice });
  const fresh = await ctx.readModel({ role: 'conversation' });

  invariant(retry?.kind === 'ready' && fresh?.kind === 'ready');

  expect([
    await ctx.readPrice(first.choice),
    await ctx.readPrice(retry.choice),
    await ctx.readPrice(fresh.choice),
  ]).toStrictEqual([4, 4, 9]);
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

test("it holds a request to the smaller of the window you set and the model's own, using the same context limit for named agent models", async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');
  await ctx.act('models.allow', { connectionID: ctx.account('orchard'), purpose: 'activity' });

  const choice = { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' };

  await ctx.act('models.choose', {
    conversation: choice,
    small: choice,
    agentModels: {
      careful: { choice, about: 'For long research.' },
      swift: { choice, about: 'For short replies.' },
    },
    contextWindows: { conversation: 300_000 },
  });

  const models = [
    await ctx.readModel({ role: 'conversation' }),
    await ctx.readModel({ agentModel: 'careful' }),
    await ctx.readModel({ agentModel: 'swift' }),
    await ctx.readModel({ role: 'small' }),
  ];

  expect(
    models.map((model) => (model?.kind === 'ready' ? model.contextWindow : model)),
  ).toStrictEqual([100_000, 100_000, 100_000, 100_000]);
});

test('it keeps the concrete model for a turn after you remove its named agent choice', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');

  const choice = { provider: 'orchard', model: 'pear-1', effort: 'high' };
  const agentModel = 'steady';

  await ctx.act('models.choose', {
    agentModels: {
      [agentModel]: {
        choice: { ...choice, connectionID: ctx.account('orchard') },
        about: 'For detailed checks.',
      },
    },
  });

  const started = await ctx.readModel({ agentModel });

  invariant(started?.kind === 'ready', 'the turn has a model');

  await ctx.act('models.choose', { agentModels: { [agentModel]: null } });
  await ctx.restart({});

  const continued = await ctx.readModel({ agentModel, inTurn: started.choice });
  const next = await ctx.readModel({ agentModel });

  expect([continued?.kind === 'ready' ? continued.choice : continued, next]).toStrictEqual([
    {
      ...choice,
      connectionID: ctx.account('orchard'),
      grantID: expect.any(String),
      accountPurpose: 'conversation',
      priceBasis: '{"input":2,"output":10}',
    },
    {
      kind: 'waiting',
      provider: null,
      text: 'The model named steady was removed. Choose a model that is still available.',
    },
  ]);
});

test('it reads a changed window for a turn that has begun, and gives the whole one back', async () => {
  const ctx = await setupTest();

  await ctx.connect('orchard', 'garden-key-1');

  await ctx.act('models.choose', {
    conversation: { connectionID: ctx.account('orchard'), provider: 'orchard', model: 'pear-1' },
  });

  const inTurn = {
    connectionID: ctx.account('orchard'),
    provider: 'orchard',
    model: 'pear-1',
    effort: 'medium',
  };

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
  const result = await ctx.act('models.choose', { contextWindows: { conversation: 0 } });

  expect(result.kind).toBe('invalid');
});

test("it keeps following the distribution's model when you set a window alone", async () => {
  const ctx = await setupTest({
    first: { choice: { provider: 'orchard', model: 'pear-1', effort: 'high' } },
  });

  await ctx.act('models.choose', { contextWindows: { conversation: 60_000 } });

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

test('it approves the private range that a distribution provider uses for model requests', async () => {
  const place = { origin: 'http://10.4.0.9:8080', within: '10.4.0.0/24' };

  const provider = {
    ...buildTestProvider({ id: 'orchard', origin: place.origin }),
    reaches: place,
  };

  const ctx = await setupTest({
    providers: [provider],
    first: { choice: { provider: provider.id, model: 'pear-1', effort: 'medium' } },
  });

  const connected = await ctx.connect(provider.id, 'garden-key-1');

  await ctx.restart({
    providers: [provider],
    first: {
      choice: {
        provider: provider.id,
        model: 'pear-1',
        effort: 'medium',
        connectionID: ctx.account(provider.id),
      },
    },
  });

  const model = await ctx.readModel({ role: 'conversation' });
  const rulings = await ctx.readConnectionRulings();

  invariant('actionID' in connected && model?.kind === 'ready', 'the provider did not connect');

  expect(model.reaches).toStrictEqual([
    {
      ...place,
      coveredBy: connected.actionID,
      scope: ctx.conversationScope(provider.id),
    },
  ]);

  expect(rulings.at(-1)).toMatchObject({
    kind: 'present',
    payload: { contacts: [place] },
  });
});

test('it says how each plan that you connected stands, and of one whose key a request was refused on', async () => {
  const plans = {
    providers: [
      buildTestProvider({ id: 'orchard', isPlan: true }),
      buildTestProvider({ id: 'meadow' }),
    ],
  };

  const ctx = await setupTest(plans);
  const none = await ctx.check();

  await ctx.connect('orchard', 'garden-key-1');
  await ctx.connect('meadow', 'garden-key-2');

  await waitForQuiet();

  const signedIn = await ctx.check();

  await ctx.endRequest('orchard');

  await waitForQuiet();

  expect([none, signedIn, await ctx.check()]).toStrictEqual([
    { isReady: true, note: 'No plan is signed in.' },
    { isReady: true, note: 'The orchard: signed in.' },
    {
      isReady: false,
      issues: [
        { key: ctx.account('orchard'), text: 'The orchard refused its key.', needsUser: true },
      ],
    },
  ]);
});

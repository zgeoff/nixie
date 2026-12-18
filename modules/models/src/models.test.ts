import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { models } from './models.ts';
import { buildTestModelsOptions } from './test-utils/build-test-models-options.ts';
import type { TestProfile } from './test-utils/build-test-models-options.ts';
import type { ModelRole } from './types.ts';

async function setupTest(bootstrap: { profile: TestProfile; contextWindow: number } | null) {
  const built = models(buildTestModelsOptions(bootstrap));

  const testHost = await startTestHost({ features: [built.feature], startMs: 1_000_000 });

  const owner = testHost.capability();

  return {
    clock: testHost.clock,
    owner,
    readRole: (role: ModelRole) => testHost.host.writePorts((wired) => built.readRole(wired, role)),
    readHasPrices: (role: ModelRole) =>
      testHost.host.writePorts((wired) => built.hasPrices(wired, role)),
    readAnswerPrice: (role: ModelRole, model: string, startedAtMs: number) =>
      testHost.host.writePorts((wired) =>
        built.priceAnswer(wired, role, {
          usage: {
            inputTokens: 1_000_000,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 100_000,
          },
          source: { provider: 'orchard', api: 'orchard-messages', model },
          startedAtMs,
        }),
      ),
    restart: async () => {
      const next = await testHost.restart([built.feature]);

      return (role: ModelRole) => next.host.writePorts((wired) => built.readRole(wired, role));
    },
  };
}

test('it starts with nothing configured and gives each role no profile', async () => {
  const ctx = await setupTest(null);

  const roles = {
    conversation: await ctx.readRole('conversation'),
    task: await ctx.readRole('task'),
  };

  expect(roles).toStrictEqual({ conversation: { kind: 'none' }, task: { kind: 'none' } });
});

test('it runs both roles on the deployment profile when nothing is stored, unpriced', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  const roles = {
    conversation: await ctx.readRole('conversation'),
    task: await ctx.readRole('task'),
    hasPrices: await ctx.readHasPrices('task'),
  };

  expect(roles).toStrictEqual({
    conversation: {
      kind: 'set',
      from: 'bootstrap',
      profileID: null,
      profile: expect.objectContaining({ model: 'orchard-large' }),
      contextWindow: 100_000,
      isPriced: false,
      issue: null,
      changedAtMs: null,
    },
    task: {
      kind: 'set',
      from: 'bootstrap',
      profileID: null,
      profile: expect.objectContaining({ model: 'orchard-large' }),
      contextWindow: 100_000,
      isPriced: false,
      issue: null,
      changedAtMs: null,
    },
    hasPrices: false,
  });
});

test('it runs the conversation and tasks on different models of the one binding', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'quick',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: { input: 1, output: 5 },
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily', task: 'quick' });

  const roles = {
    conversation: await ctx.readRole('conversation'),
    task: await ctx.readRole('task'),
  };

  expect(roles).toStrictEqual({
    conversation: {
      kind: 'set',
      from: 'stored',
      profileID: 'daily',
      profile: {
        api: 'orchard-messages',
        baseURL: 'https://models.orchard.test/v1',
        model: 'orchard-large',
        credential: { kind: 'api_key' },
        effort: 'high',
        cacheLifetime: 'short',
      },
      contextWindow: 200_000,
      isPriced: true,
      issue: null,
      changedAtMs: expect.any(Number),
    },
    task: {
      kind: 'set',
      from: 'stored',
      profileID: 'quick',
      profile: {
        api: 'orchard-messages',
        baseURL: 'https://models.orchard.test/v1',
        model: 'orchard-small',
        credential: { kind: 'api_key' },
        effort: 'low',
        cacheLifetime: 'short',
      },
      contextWindow: 50_000,
      isPriced: true,
      issue: null,
      changedAtMs: expect.any(Number),
    },
  });
});

test('it moves tasks back to the conversation profile when the task role is cleared', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: null,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'quick',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: null,
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily', task: 'quick' });

  const cleared = await ctx.owner.act('models.set-roles', { task: null });
  const task = await ctx.readRole('task');

  expect(cleared).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'applied', version: 4 },
    sources: [],
  });

  expect(task).toStrictEqual(expect.objectContaining({ kind: 'set', profileID: 'daily' }));
});

test('it keeps the stored roles across a restart', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'quick',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: null,
  });

  await ctx.owner.act('models.set-roles', { task: 'quick' });

  const readRole = await ctx.restart();
  const task = await readRole('task');

  expect(task).toStrictEqual(expect.objectContaining({ kind: 'set', profileID: 'quick' }));
});

test.each([
  ['another api', { api: 'orchard-plan' }, 'api'],
  ['another origin', { baseURL: 'https://models.elsewhere.test/v1' }, 'baseURL'],
  ['another credential', { credential: 'claude_plan' }, 'credential'],
] as const)('it refuses a profile on %s, and stores nothing', async (_name, route, field) => {
  const sentence = `A profile runs only on the deployment's model binding, and its ${field} differs. Leave ${field} out, or set it to the binding's.`;

  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  const refused = await ctx.owner.act('models.set-profile', {
    profileID: 'elsewhere',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: null,
    ...route,
  });

  const read = await ctx.owner.act('models.read', {});

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'other-route', field },
    sentence,
  });

  expect(read).toStrictEqual(
    expect.objectContaining({ value: expect.objectContaining({ profiles: [], version: 0 }) }),
  );
});

test('it refuses every stored profile when the deployment has no model binding', async () => {
  const ctx = await setupTest(null);

  const refused = await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: null,
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'no-binding' },
    sentence:
      'No model binding is configured, so no profile can run: set NIXIE_MODEL_API and the other NIXIE_MODEL_* settings first.',
  });
});

test('it refuses a profile the provider rules refuse, naming the field', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  const refused = await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'max',
    contextWindow: 200_000,
    prices: null,
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'invalid', issue: 'set effort to low, medium, high or xhigh' },
    sentence: "The profile can't be saved: set effort to low, medium, high or xhigh.",
  });
});

test('it refuses a change made from an older version', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: null,
  });

  const refused = await ctx.owner.act('models.set-roles', { conversation: 'daily', base: 0 });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'stale', current: 1 },
    sentence: 'The model settings changed since you opened them. Reload them and try again.',
  });
});

test('it refuses to remove a profile a role runs on', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: null,
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });

  const refused = await ctx.owner.act('models.remove-profile', { profileID: 'daily' });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'in-use', roles: ['conversation'] },
    sentence: 'The conversation role runs on this profile. Choose another profile for it first.',
  });
});

test('it refuses a role naming a profile that is not defined', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  const refused = await ctx.owner.act('models.set-roles', { task: 'nowhere' });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-defined', profileID: 'nowhere' },
    sentence: 'No profile has the ID nowhere.',
  });
});

test('it prices a task request at its profile rates, and an unpriced task profile at null', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'quick',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: null,
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily', task: 'quick' });

  ctx.clock.advance(1000);

  const startedAtMs = ctx.clock.now();

  const prices = {
    conversation: await ctx.readAnswerPrice('conversation', 'orchard-large', startedAtMs),
    task: await ctx.readAnswerPrice('task', 'orchard-small', startedAtMs),
    conversationHasPrices: await ctx.readHasPrices('conversation'),
    taskHasPrices: await ctx.readHasPrices('task'),
  };

  expect(prices).toStrictEqual({
    conversation: 4.5,
    task: null,
    conversationHasPrices: true,
    taskHasPrices: false,
  });
});

test('it gives no price to a request that started before its rates changed', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });

  ctx.clock.advance(1000);

  const startedAtMs = ctx.clock.now();

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 30, output: 150 },
  });

  const price = await ctx.readAnswerPrice('task', 'orchard-large', startedAtMs);

  expect(price).toBeNull();
});

test('it keeps the price of a running request when another profile changes', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });

  ctx.clock.advance(1000);

  const startedAtMs = ctx.clock.now();

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-profile', {
    profileID: 'spare',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: { input: 1, output: 5 },
  });

  const price = await ctx.readAnswerPrice('task', 'orchard-large', startedAtMs);

  expect(price).toBe(4.5);
});

test('it prices a request at the rates in force when it started, not when its model was chosen', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });
  await ctx.readRole('task');

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 6, output: 30 },
  });

  ctx.clock.advance(1000);

  const startedAtMs = ctx.clock.now();

  const price = await ctx.readAnswerPrice('task', 'orchard-large', startedAtMs);

  expect(price).toBe(9);
});

test('it gives no price when the role moved to another profile of the same model during the request', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'dear',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 30, output: 150 },
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });

  ctx.clock.advance(1000);

  const startedAtMs = ctx.clock.now();

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-roles', { conversation: 'dear' });

  const price = await ctx.readAnswerPrice('task', 'orchard-large', startedAtMs);

  expect(price).toBeNull();
});

test('it keeps the price of a running request when its profile is saved again unchanged', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });

  ctx.clock.advance(1000);

  const startedAtMs = ctx.clock.now();

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  const price = await ctx.readAnswerPrice('task', 'orchard-large', startedAtMs);

  expect(price).toBe(4.5);
});

test('it reports when the role or its profile last changed, and ignores other profiles', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });

  const roleChangedAtMs = ctx.clock.now();

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-profile', {
    profileID: 'spare',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: null,
  });

  const role = await ctx.readRole('task');

  expect(role).toStrictEqual(
    expect.objectContaining({ kind: 'set', changedAtMs: roleChangedAtMs }),
  );
});

test('it shows the owner the binding, profiles, roles and changes, with no key', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'orchard-messages',
      baseURL: 'https://models.orchard.test/v1',
      model: 'orchard-large',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 100_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: { input: 3, output: 15 },
  });

  const read = await ctx.owner.act('models.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      version: 1,
      binding: {
        api: 'orchard-messages',
        baseURL: 'https://models.orchard.test/v1',
        credential: 'api_key',
      },
      profiles: [
        {
          profileID: 'daily',
          model: 'orchard-large',
          effort: 'high',
          cacheLifetime: null,
          maxTokens: null,
          contextWindow: 200_000,
          prices: { input: 3, output: 15 },
          issue: null,
        },
      ],
      roles: { conversation: null, task: null },
      effective: {
        conversation: {
          kind: 'set',
          from: 'bootstrap',
          profileID: null,
          model: 'orchard-large',
          contextWindow: 100_000,
          isPriced: false,
          issue: null,
        },
        task: {
          kind: 'set',
          from: 'bootstrap',
          profileID: null,
          model: 'orchard-large',
          contextWindow: 100_000,
          isPriced: false,
          issue: null,
        },
      },
      issues: [],
      signIn: null,
      changes: [{ version: 1, atMs: 1_000_000, actorID: 'owner', keys: ['profiles'] }],
    },
    sources: [],
  });
});

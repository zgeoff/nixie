import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ProviderProfile } from '@heynixie/model-provider';
import invariant from 'tiny-invariant';
import { buildNixieModels } from '../start/build-nixie-models.ts';
import { readRoleModel } from './read-role-model.ts';

async function setupTest(bootstrap: { profile: ProviderProfile; contextWindow: number } | null) {
  const built = buildNixieModels(bootstrap);

  const testHost = await startTestHost({ features: [built.feature], startMs: 1_000_000 });

  const providerModels: string[] = [];

  return {
    clock: testHost.clock,
    owner: testHost.capability(),
    providerModels,
    readModel: () =>
      readRoleModel({
        readRole: (wired) => built.readRole(wired, 'conversation'),
        runRead: (work) => testHost.host.writePorts(work),
        makeProvider: (profile) => {
          providerModels.push(profile.model);

          return buildScriptedProvider().provider;
        },
      }),
    readIsCurrent: (check: (wired: Parameters<typeof built.readRole>[0]) => Promise<boolean>) =>
      testHost.host.writePorts(check),
  };
}

test("it builds the provider from the deployment's profile with that profile's window", async () => {
  const ctx = await setupTest({
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-large',
      baseURL: 'https://models.orchard.test/v1',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
  });

  const model = await ctx.readModel();

  expect([model?.contextWindow, ctx.providerModels]).toStrictEqual([200_000, ['orchard-large']]);
});

test('it gives no model while the role has no profile, so the turn waits', async () => {
  const ctx = await setupTest(null);
  const model = await ctx.readModel();

  expect(model).toBeNull();
});

test("it builds the provider from the profile the owner chose for the role, at that profile's window", async () => {
  const ctx = await setupTest({
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-large',
      baseURL: 'https://models.orchard.test/v1',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'quick',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: null,
  });

  await ctx.owner.act('models.set-roles', { conversation: 'quick' });

  const model = await ctx.readModel();

  expect([model?.contextWindow, ctx.providerModels]).toStrictEqual([50_000, ['orchard-small']]);
});

test('it reports a picked model stale once the role moves to another profile', async () => {
  const ctx = await setupTest({
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-large',
      baseURL: 'https://models.orchard.test/v1',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
  });

  const model = await ctx.readModel();

  invariant(model?.isCurrent !== undefined, 'a picked model checks that it is current');

  const isCurrent = model.isCurrent;

  const before = await ctx.readIsCurrent(isCurrent);

  await ctx.owner.act('models.set-profile', {
    profileID: 'quick',
    model: 'orchard-small',
    effort: 'low',
    contextWindow: 50_000,
    prices: null,
  });

  await ctx.owner.act('models.set-roles', { conversation: 'quick' });

  const after = await ctx.readIsCurrent(isCurrent);

  expect([before, after]).toStrictEqual([true, false]);
});

test("it reports a picked model stale once its own profile's fields change", async () => {
  const ctx = await setupTest({
    profile: {
      api: 'anthropic-messages',
      model: 'orchard-large',
      baseURL: 'https://models.orchard.test/v1',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    contextWindow: 200_000,
  });

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'medium',
    contextWindow: 200_000,
    prices: null,
  });

  await ctx.owner.act('models.set-roles', { conversation: 'daily' });

  const model = await ctx.readModel();

  invariant(model?.isCurrent !== undefined, 'a picked model checks that it is current');

  const isCurrent = model.isCurrent;

  ctx.clock.advance(1000);

  await ctx.owner.act('models.set-profile', {
    profileID: 'daily',
    model: 'orchard-large',
    effort: 'high',
    contextWindow: 200_000,
    prices: null,
  });

  const after = await ctx.readIsCurrent(isCurrent);

  expect(after).toBe(false);
});

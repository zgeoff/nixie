import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { models } from '@heynixie/models';
import invariant from 'tiny-invariant';
import { buildDeploymentModel } from '../start/build-deployment-model.ts';
import { readRoleModel } from './read-role-model.ts';

interface SetupOptions {
  readonly hasModel: boolean;
}

async function setupTest(options: SetupOptions) {
  const garden = buildDeploymentModel({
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

  const built = models({
    providers: garden.providers,
    ...(options.hasModel && { first: garden.first }),
    fetch: () => Promise.reject(new Error('the test sends nothing')),
  });

  const testHost = await startTestHost({ features: [built.feature], startMs: 1_000_000 });

  return {
    choose: (id: string, effort: string) =>
      testHost.capability().act('models.choose', {
        conversation: { provider: 'deployment', model: id, effort },
      }),
    readModel: () =>
      testHost.host.readPorts((wired) =>
        readRoleModel(wired, (at) => built.readRole(at, 'conversation')),
      ),
    readIsCurrent: (check: (wired: Parameters<typeof built.readRole>[0]) => Promise<boolean>) =>
      testHost.host.readPorts(check),
  };
}

test('it runs on the model in the settings of the deployment, with the window they give', async () => {
  const ctx = await setupTest({ hasModel: true });
  const model = await ctx.readModel();

  expect([model?.contextWindow, model?.profile]).toStrictEqual([
    200_000,
    expect.objectContaining({ model: 'orchard-large', effort: 'medium' }),
  ]);
});

test('it gives no model while nobody chose one, so the turn waits', async () => {
  const ctx = await setupTest({ hasModel: false });
  const model = await ctx.readModel();

  expect(model).toBeNull();
});

test.each([
  ['another model', 'claude-haiku-5-5', 'medium'],
  ['another effort', 'orchard-large', 'high'],
])('it reports a picked model stale once the user chooses %s', async (_name, id, effort) => {
  const ctx = await setupTest({ hasModel: true });
  const model = await ctx.readModel();

  invariant(model?.isCurrent !== undefined, 'a picked model checks that it is current');

  const before = await ctx.readIsCurrent(model.isCurrent);

  await ctx.choose(id, effort);

  const after = await ctx.readIsCurrent(model.isCurrent);

  expect([before, after]).toStrictEqual([true, false]);
});

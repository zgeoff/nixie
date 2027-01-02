import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

async function setupTest() {
  const state = { origin: 'https://orchard.test' };

  const ctx = await startTestDistribution(() => {
    const models = createModels({
      providers: [buildTestProvider({ id: 'orchard', origin: state.origin })],
    });

    return { features: [models.withInspection(EMPTY_MODEL_INSPECTION)] as const };
  });

  return {
    ...ctx,
    state,
    connect: (label: string, key: string) =>
      ctx.owner.act('models.connect', { provider: 'orchard', label, key }),
    choose: (connectionID: string) =>
      ctx.owner.act('models.choose', {
        conversation: { provider: 'orchard', connectionID, model: 'pear-1' },
      }),
    read: () => ctx.owner.act('models.read', {}),
  };
}

test('it refuses an unknown permission even when asked to stop it', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect('Oak', 'cedar-rain-rose');

  const refused = await ctx.owner.attempt('models.revoke', {
    connectionID: connected.connectionID,
    purpose: 'invented',
  });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'unsupported' } });
});

test('it keeps the selected account disabled until that account has permission', async () => {
  const ctx = await setupTest();
  const first = await ctx.connect('Garden', 'chervil-tulip-pear');
  const second = await ctx.connect('Nursery', 'daffodil-elm-clover');

  await ctx.owner.act('models.allow', {
    connectionID: first.connectionID,
    purpose: 'conversation',
  });

  await ctx.choose(second.connectionID);

  const read = await ctx.read();

  expect({
    waiting: read.conversation.waiting,
    accounts: read.connections.map((account) => [account.label, account.permissions]),
  }).toStrictEqual({
    waiting: expect.stringContaining('conversation'),
    accounts: [
      ['Garden', ['conversation']],
      ['Nursery', []],
    ],
  });
});

test('it retires one account permanently while another account stays usable after restart', async () => {
  const ctx = await setupTest();
  const first = await ctx.connect('East', 'mint-tulip-pear');
  const second = await ctx.connect('West', 'daisy-elm-clover');

  await ctx.owner.act('models.allow', {
    connectionID: second.connectionID,
    purpose: 'conversation',
  });

  await ctx.choose(second.connectionID);
  await ctx.owner.act('models.disconnect', { connectionID: first.connectionID });
  await ctx.restart();

  const read = await ctx.read();

  expect({
    waiting: read.conversation.waiting,
    accounts: read.connections.map((account) => account.connectionID),
  }).toStrictEqual({ waiting: null, accounts: [second.connectionID] });
});

test('it asks again for a new destination and uses the fresh permission', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect('Nursery', 'rhubarb-sage-fennel');

  const connectionID = connected.connectionID;
  const given = { connectionID, purpose: 'conversation' };

  await ctx.owner.act('models.allow', given);
  await ctx.choose(connectionID);

  ctx.state.origin = 'https://elsewhere.test';

  await ctx.restart();

  const changed = await ctx.read();

  expect(changed.conversation.waiting).toContain('Approve');
  expect(changed.connections[0]?.permissions).toStrictEqual([]);

  await ctx.owner.act('models.allow', given);

  const approved = await ctx.read();

  expect(approved.conversation.waiting).toBeNull();
});

test('it refuses rotation from a stale approval after another key took its place', async () => {
  const ctx = await setupTest();
  const connected = await ctx.connect('Garden', 'mint-tulip-pear');

  const connectionID = connected.connectionID;
  const rotation = { connectionID, expectedRevision: 1, sameAccount: true as const };

  await ctx.owner.act('models.replace', { ...rotation, key: 'marigold-mint-leaf' });

  const result = await ctx.owner.attempt('models.replace', {
    ...rotation,
    key: 'wild-parsley-lemon',
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'changed' } });
});

import { expect, test } from 'bun:test';
import { buildAgentLookup } from '../test-utils/build-agent-lookup.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import { readHeldItems } from './read-held-items.ts';
import type { ItemOwner, Reach, Whose } from './types.ts';

async function setupTest() {
  const garden = await startGarden();

  const agents = buildAgentLookup({ userIDs: ['user'], originalID: 'fern', otherIDs: ['moss'] });

  const owners = new Map<string, ItemOwner>([
    ['own', { makerActorID: 'moss', isSystem: false }],
    ['shared', { makerActorID: 'fern', isSystem: true }],
    ['other', { makerActorID: 'fern', isSystem: false }],
  ]);

  const reach: Reach = { kind: 'agent', agentID: 'moss', makers: { only: 'moss' } };

  const read = (whose?: Whose) =>
    garden.read((tx) => readHeldItems(tx.wired, owners, { agents, reach, whose }));

  return { read };
}

test('it holds the caller own items and the system ones, and no other', async () => {
  const ctx = await setupTest();
  const held = await ctx.read();

  expect([...held]).toStrictEqual([
    ['own', { agentID: 'moss', isSystem: false, isOwn: true }],
    ['shared', { agentID: 'fern', isSystem: true, isOwn: false }],
  ]);
});

test.each([
  ['system', 'system', ['shared']],
  ['one agent', { agentID: 'moss' }, ['own']],
] as const)('it narrows to %s', async (_name, whose, expected) => {
  const ctx = await setupTest();
  const held = await ctx.read(whose);

  expect([...held.keys()]).toStrictEqual([...expected]);
});

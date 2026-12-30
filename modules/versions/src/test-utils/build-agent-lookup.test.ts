import { expect, test } from 'bun:test';
import type { Reach } from '../reach/types.ts';
import { buildAgentLookup } from './build-agent-lookup.ts';
import { startGarden } from './start-garden.ts';

async function setupTest() {
  const garden = await startGarden();

  const agents = buildAgentLookup({ userIDs: ['user'], originalID: 'fern', otherIDs: ['moss'] });

  return {
    readReach: (actorID: string) =>
      garden.read((tx) => agents.readReach(tx.wired, { id: actorID })),
    readAgentID: (actorID: string) => garden.read((tx) => agents.readAgentID(tx.wired, actorID)),
  };
}

test.each<[string, Reach | null]>([
  ['user', { kind: 'every' }],
  ['fern', { kind: 'agent', agentID: 'fern', makers: { except: ['moss'] } }],
  ['moss', { kind: 'agent', agentID: 'moss', makers: { only: 'moss' } }],
  ['stranger', null],
])('it gives %s its reach', async (actorID, expected) => {
  const ctx = await setupTest();
  const reach = await ctx.readReach(actorID);

  expect(reach).toStrictEqual(expected);
});

test.each([
  ['moss', 'moss'],
  ['user', 'fern'],
])('it names the agent that what %s made belongs to', async (maker, expected) => {
  const ctx = await setupTest();
  const agentID = await ctx.readAgentID(maker);

  expect(agentID).toBe(expected);
});

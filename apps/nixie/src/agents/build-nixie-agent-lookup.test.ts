import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Reach } from '@heynixie/versions';
import { buildNixieAgentLookup } from './build-nixie-agent-lookup.ts';

// The original agent, one more agent, and the user.
async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const agents = [
    {
      agentID: 'first',
      actorID: 'first-actor',
      name: 'Wren',
      state: 'active' as const,
      isOriginal: true,
    },
    {
      agentID: 'second',
      actorID: 'second-actor',
      name: 'Tern',
      state: 'retired' as const,
      isOriginal: false,
    },
  ];

  const lookup = buildNixieAgentLookup({
    isUser: (actor) => actor.id === 'user-actor',
    originalActorID: 'first-actor',
    readRegistry: () => ({
      directory: {
        listAgents: () => agents,
      },
      readByActor: () => Promise.resolve({ kind: 'retired' as const }),
    }),
  });

  return { lookup, testHost };
}

test.each<[name: string, actorID: string, reach: Reach | null]>([
  ['the user', 'user-actor', { kind: 'every' }],
  [
    'the original agent',
    'first-actor',
    { kind: 'agent', agentID: 'first', makers: { except: ['second-actor'] } },
  ],
  [
    'another agent',
    'second-actor',
    { kind: 'agent', agentID: 'second', makers: { only: 'second-actor' } },
  ],
  ['an actor of no agent', 'stranger', null],
])('it gives %s its reach', async (_name, actorID, expected) => {
  const ctx = await setupTest();

  const reach = await ctx.testHost.host.writePorts((wired) =>
    ctx.lookup.readReach(wired, { id: actorID }),
  );

  expect(reach).toStrictEqual(expected);
});

test.each([
  ['its maker', 'second-actor', 'second'],
  ['the original agent when no agent made it', 'user-actor', 'first'],
])('it gives an item to %s', async (_name, makerActorID, expected) => {
  const ctx = await setupTest();

  const agentID = await ctx.testHost.host.writePorts((wired) =>
    ctx.lookup.readAgentID(wired, makerActorID),
  );

  expect(agentID).toBe(expected);
});

test.each([
  ['a retired agent', 'second', 'Tern'],
  ['no agent', 'third', null],
])('it names %s', async (_name, agentID, expected) => {
  const ctx = await setupTest();

  const name = await ctx.testHost.host.writePorts((wired) =>
    ctx.lookup.readAgentName(wired, agentID),
  );

  expect(name).toBe(expected);
});

test.each([
  ['the user', 'user-actor', true],
  ['an actor of no agent', 'stranger', false],
])('it answers whether %s may read memory', async (_name, actorID, expected) => {
  const ctx = await setupTest();

  const hasMemory = await ctx.testHost.host.writePorts((wired) =>
    ctx.lookup.readHasMemory(wired, { id: actorID }),
  );

  expect(hasMemory).toBe(expected);
});

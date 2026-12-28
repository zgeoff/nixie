import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { agents } from '../agents.ts';

async function setupTest() {
  const current: { value: ReturnType<typeof agents> | null } = { value: null };

  const ctx = await startTestDistribution((given) => {
    const registry = agents({
      isOwner: (actor) => actor.id === given.owner.id,
      ownerName: 'Kit',
      originalActor: given.assistant,
      installedActors: [given.owner, given.assistant],
      listPermitted: () => [{ operation: 'agents.list', toolName: 'agents_list' }],
      keptOperations: [],
      memoryOperations: [],
      creationQuestionLimitMs: 500,
    });

    current.value = registry;

    return { features: [registry.feature] as const };
  });

  const readRegistry = () => {
    invariant(current.value, 'the feature started');

    return current.value;
  };

  return Object.assign(ctx, {
    readRegistry,
    registerOriginal: () =>
      ctx.kernel.host.writePorts((wired) => readRegistry().registerOriginal(wired)),
    readAgent: (agentID: string) =>
      ctx.kernel.host.readPorts((wired) => readRegistry().readAgent(wired, agentID)),
  });
}

test('it forgets the words of an agent and keeps its actor, stopped and unnamed', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    instructions: 'Give distances in miles.',
    tools: ['agents_list'],
  });

  const before = await ctx.readAgent(created.agentID);

  invariant(before.kind === 'active' && before.identity.lifetime, 'the new agent has a lifetime');

  const working = ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['agents.list'],
    { cause: [before.identity.lifetime] },
  );

  await ctx.owner.act('agents.forget', { agentID: created.agentID });

  const afterwards = await working.act('agents.list', {});
  const read = await ctx.readAgent(created.agentID);

  const entry = ctx.readRegistry().directory.findActor(before.identity.actor.id);

  const listed = await ctx.owner.act('agents.list', {});

  expect({ afterwards, read, entry, listed }).toStrictEqual({
    afterwards: expect.objectContaining({ kind: 'revoked' }),
    read: {
      kind: 'forgotten',
      identity: { ...before.identity, actor: { id: before.identity.actor.id, label: 'an agent' } },
    },
    entry: { state: 'retired', actor: { id: before.identity.actor.id, label: 'an agent' } },
    listed: { agents: [] },
  });
});

test.each<
  ['agents.read' | 'agents.edit' | 'agents.retire' | 'agents.restore' | 'agents.forget', object]
>([
  ['agents.read', {}],
  ['agents.edit', { version: 1, name: 'Flint' }],
  ['agents.retire', {}],
  ['agents.restore', {}],
  ['agents.forget', {}],
])('it answers %s on a forgotten agent as missing', async (operation, input) => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });

  await ctx.owner.act('agents.forget', { agentID: created.agentID });

  const result = await ctx.owner.attempt(operation, { agentID: created.agentID, ...input });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'missing' } });
});

test('it refuses to clone a forgotten agent', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });

  await ctx.owner.act('agents.forget', { agentID: created.agentID });

  const result = await ctx.owner.attempt('agents.clone', {
    sourceID: created.agentID,
    name: 'Rowan',
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'missing' } });
});

test('it refuses to forget the original agent', async () => {
  const ctx = await setupTest();
  const original = await ctx.registerOriginal();

  invariant('agentID' in original, 'the original agent was recorded');

  const result = await ctx.owner.attempt('agents.forget', { agentID: original.agentID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'keeps-original' } });
});

test('it keeps a forgotten agent unnamed and retired at the next start', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });

  await ctx.owner.act('agents.retire', { agentID: created.agentID });
  await ctx.owner.act('agents.restore', { agentID: created.agentID });
  await ctx.owner.act('agents.forget', { agentID: created.agentID });

  const actorsBefore = ctx.readRegistry().directory.listActors();

  const readBefore = await ctx.readAgent(created.agentID);

  await ctx.restart();

  const actorsAfter = ctx.readRegistry().directory.listActors();

  const readAfter = await ctx.readAgent(created.agentID);

  expect({ actorsAfter, readAfter }).toStrictEqual({
    actorsAfter: actorsBefore,
    readAfter: readBefore,
  });

  expect(actorsAfter.map((entry) => [entry.actor.label, entry.state])).toStrictEqual([
    ['an agent', 'retired'],
  ]);
});

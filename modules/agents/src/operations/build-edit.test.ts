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
      listPermitted: () => [
        { operation: 'agents.list', toolName: 'agents_list' },
        { operation: 'agents.read', toolName: 'agents_read' },
      ],
      keptOperations: [],
      memoryOperations: [],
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
    readAgent: (agentID: string) =>
      ctx.kernel.host.readPorts((wired) => readRegistry().readAgent(wired, agentID)),
  });
}

test.each([
  ['takes a tool away', { tools: ['agents_list'] }],
  ['swaps a tool for another', { tools: ['agents_read'] }],
  ['turns shared memory off', { memory: false }],
])('it ends the capabilities of an agent when an edit %s', async (_case, change) => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    memory: true,
    tools: _case === 'swaps a tool for another' ? ['agents_list'] : ['agents_list', 'agents_read'],
  });

  const before = await ctx.readAgent(created.agentID);

  invariant(before.kind === 'active' && before.identity.lifetime, 'the new agent has a lifetime');

  const held = ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['agents.list'],
    { cause: [before.identity.lifetime] },
  );

  await ctx.owner.act('agents.edit', { agentID: created.agentID, version: 1, ...change });

  const after = await ctx.readAgent(created.agentID);

  invariant(after.kind === 'active' && after.identity.lifetime, 'the agent stays active');

  const fresh = ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['agents.list'],
    { cause: [after.identity.lifetime] },
  );

  const byHeld = await held.act('agents.list', {});
  const byFresh = await fresh.act('agents.list', {});

  expect({
    byHeld: byHeld.kind,
    byFresh: byFresh.kind,
    entry: ctx.readRegistry().directory.findActor(before.identity.actor.id),
  }).toStrictEqual({
    byHeld: 'revoked',
    byFresh: 'done',
    entry: { state: 'active', actor: before.identity.actor, lifetime: after.identity.lifetime },
  });
});

test('it keeps the capabilities of an agent when an edit only adds to its grant', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate', tools: ['agents_list'] });
  const before = await ctx.readAgent(created.agentID);

  invariant(before.kind === 'active' && before.identity.lifetime, 'the new agent has a lifetime');

  const held = ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['agents.list'],
    { cause: [before.identity.lifetime] },
  );

  await ctx.owner.act('agents.edit', {
    agentID: created.agentID,
    version: 1,
    name: 'Flint',
    memory: true,
    tools: ['agents_list', 'agents_read'],
  });

  const after = await ctx.readAgent(created.agentID);

  invariant(after.kind === 'active', 'the agent stays active');

  const byHeld = await held.act('agents.list', {});

  expect({ byHeld: byHeld.kind, lifetime: after.identity.lifetime }).toStrictEqual({
    byHeld: 'done',
    lifetime: before.identity.lifetime,
  });
});

test('it rebuilds the lifetime of a narrowed grant at the next start', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate', tools: ['agents_list'] });

  await ctx.owner.act('agents.edit', { agentID: created.agentID, version: 1, tools: [] });
  await ctx.owner.act('agents.edit', { agentID: created.agentID, version: 2, name: 'Flint' });

  const actorsBefore = ctx.readRegistry().directory.listActors();

  const readBefore = await ctx.readAgent(created.agentID);

  await ctx.restart();

  const actorsAfter = ctx.readRegistry().directory.listActors();

  const readAfter = await ctx.readAgent(created.agentID);

  expect({ actorsAfter, readAfter }).toStrictEqual({
    actorsAfter: actorsBefore,
    readAfter: readBefore,
  });
});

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

test('it restores a retired agent with its words and actor, and none of its access', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    persona: 'Dry and brief.',
    model: 'pebble',
    memory: true,
    tools: ['agents_list'],
  });

  const before = await ctx.readAgent(created.agentID);

  invariant(before.kind === 'active', 'the new agent is active');

  await ctx.owner.act('agents.retire', { agentID: created.agentID });

  const restored = await ctx.owner.act('agents.restore', { agentID: created.agentID });
  const after = await ctx.readAgent(created.agentID);

  invariant(
    after.kind === 'active' && after.identity.lifetime,
    'the restored agent has a lifetime',
  );

  expect({
    after,
    isNewLifetime: after.identity.lifetime?.id !== before.identity.lifetime?.id,
    entry: ctx.readRegistry().directory.findActor(before.identity.actor.id),
  }).toStrictEqual({
    after: {
      kind: 'active',
      identity: {
        ...before.identity,
        lifetime: { type: 'agents.lifetime', id: expect.any(String) },
      },
      profile: {
        name: 'Slate',
        persona: 'Dry and brief.',
        instructions: null,
        model: 'pebble',
        sharedMemory: false,
        version: restored.version,
      },
      access: { kind: 'listed', operations: [] },
    },
    isNewLifetime: true,
    entry: { state: 'active', actor: before.identity.actor, lifetime: after.identity.lifetime },
  });
});

test('it keeps the work from before a retirement stopped once the agent is restored', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });
  const before = await ctx.readAgent(created.agentID);

  invariant(before.kind === 'active' && before.identity.lifetime, 'the new agent has a lifetime');

  const earlier = ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['agents.list'],
    { cause: [before.identity.lifetime] },
  );

  await ctx.owner.act('agents.retire', { agentID: created.agentID });
  await ctx.owner.act('agents.restore', { agentID: created.agentID });

  const after = await ctx.readAgent(created.agentID);

  invariant(after.kind === 'active' && after.identity.lifetime, 'the agent has a new lifetime');

  const later = ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['agents.list'],
    { cause: [after.identity.lifetime] },
  );

  const stopped = await earlier.act('agents.list', {});
  const running = await later.act('agents.list', {});

  expect({ stopped, running }).toStrictEqual({
    stopped: expect.objectContaining({ kind: 'revoked' }),
    running: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [{ type: 'agents.agent', id: created.agentID }],
      value: {
        agents: [{ agentID: created.agentID, name: 'Slate', state: 'active', isOriginal: false }],
      },
    },
  });
});

test('it refuses to restore an agent that is not retired', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });
  const result = await ctx.owner.attempt('agents.restore', { agentID: created.agentID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-retired' } });
});

test('it refuses to restore an agent whose name another one has taken', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });

  await ctx.owner.act('agents.retire', { agentID: created.agentID });
  await ctx.owner.act('agents.create', { name: 'Slate' });

  const result = await ctx.owner.attempt('agents.restore', { agentID: created.agentID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'name-taken' } });
});

test('it keeps a restored agent under its new lifetime at the next start', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });

  await ctx.owner.act('agents.retire', { agentID: created.agentID });
  await ctx.owner.act('agents.restore', { agentID: created.agentID });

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

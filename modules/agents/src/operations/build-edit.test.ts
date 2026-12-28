import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { agents } from '../agents.ts';

async function setupTest() {
  const current: { value: ReturnType<typeof agents> | null } = { value: null };

  const permitted = [
    { operation: 'agents.list', toolName: 'agents_list' },
    { operation: 'agents.read', toolName: 'agents_read' },
    { operation: 'notes.recall', toolName: 'notes_recall' },
    { operation: 'shelf.open', toolName: 'shelf_open', covers: ['notes.recall'] },
  ];

  const ctx = await startTestDistribution((given) => {
    const registry = agents({
      isOwner: (actor) => actor.id === given.owner.id,
      ownerName: 'Kit',
      originalActor: given.assistant,
      installedActors: [given.owner, given.assistant],
      listPermitted: () => permitted,
      keptOperations: [],
      memoryOperations: ['notes.recall'],
    });

    current.value = registry;

    return { features: [registry.feature] as const };
  });

  const readRegistry = () => {
    invariant(current.value, 'the feature started');

    return current.value;
  };

  return Object.assign(ctx, {
    permitted,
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

test('it takes away the tools that need shared memory when an edit turns it off', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    memory: true,
    tools: ['agents_list', 'notes_recall', 'shelf_open'],
  });

  await ctx.owner.act('agents.edit', { agentID: created.agentID, version: 1, memory: false });

  const settings = await ctx.owner.act('agents.read', { agentID: created.agentID });
  const read = await ctx.readAgent(created.agentID);

  invariant(read.kind === 'active', 'the agent stays active');

  expect({ settings, access: read.access }).toStrictEqual({
    settings: {
      agentID: created.agentID,
      state: 'active',
      isOriginal: false,
      version: 2,
      name: 'Slate',
      persona: null,
      instructions: null,
      model: null,
      memory: false,
      tools: ['agents_list'],
    },
    access: { kind: 'listed', operations: ['agents.list'] },
  });
});

test('it gives back no tool that went with shared memory when an edit turns it on again', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    memory: true,
    tools: ['agents_list', 'notes_recall', 'shelf_open'],
  });

  await ctx.owner.act('agents.edit', { agentID: created.agentID, version: 1, memory: false });
  await ctx.owner.act('agents.edit', { agentID: created.agentID, version: 2, memory: true });

  const read = await ctx.readAgent(created.agentID);

  invariant(read.kind === 'active', 'the agent stays active');

  expect({ memory: read.profile.sharedMemory, access: read.access }).toStrictEqual({
    memory: true,
    access: { kind: 'listed', operations: ['agents.list'] },
  });
});

test('it takes away a tool the assistant lacks when shared memory goes off, so it never returns', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    memory: true,
    tools: ['agents_list', 'shelf_open'],
  });

  const shelf = ctx.permitted.splice(3, 1);

  await ctx.owner.act('agents.edit', { agentID: created.agentID, version: 1, memory: false });

  ctx.permitted.push(...shelf);

  const read = await ctx.readAgent(created.agentID);

  invariant(read.kind === 'active', 'the agent stays active');

  expect(read.access).toStrictEqual({ kind: 'listed', operations: ['agents.list'] });
});

test('it refuses an edit that turns shared memory off and asks for a tool that needs it', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    memory: true,
    tools: ['agents_list', 'notes_recall'],
  });

  const result = await ctx.owner.attempt('agents.edit', {
    agentID: created.agentID,
    version: 1,
    memory: false,
    tools: ['agents_list', 'notes_recall'],
  });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'needs-shared-memory', tools: ['notes_recall'] },
  });
});

test('it shows the tools that stay on the card of an edit that turns shared memory off', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    memory: true,
    tools: ['agents_list', 'notes_recall'],
  });

  ctx.hold('agents.edit');

  await ctx.owner.attempt('agents.edit', { agentID: created.agentID, version: 1, memory: false });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'the edit raised a card');

  expect(card.description).toStrictEqual({
    sentence: 'Change the agent Slate',
    fields: [
      { label: 'Shared memory', value: 'Off' },
      { label: 'Tools', value: 'agents_list' },
    ],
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

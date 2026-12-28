import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { agents } from './agents.ts';

async function setupTest() {
  // A test narrows what an agent may be given by taking a tool out.
  const permitted = [
    { operation: 'agents.list', toolName: 'agents_list' },
    { operation: 'agents.create', toolName: 'agents_create' },
    { operation: 'shed.open', toolName: 'shed_open' },
  ];

  const current: { value: ReturnType<typeof agents> | null } = { value: null };

  const ctx = await startTestDistribution((given) => {
    const registry = agents({
      isOwner: (actor) => actor.id === given.owner.id,
      ownerName: 'Kit',
      originalActor: given.assistant,
      installedActors: [given.owner, given.assistant],
      listPermitted: () => permitted,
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
    permitted,
    readRegistry,
    registerOriginal: () =>
      ctx.kernel.host.writePorts((wired) => readRegistry().registerOriginal(wired)),
    readAgent: (agentID: string) =>
      ctx.kernel.host.readPorts((wired) => readRegistry().readAgent(wired, agentID)),
    readByActor: (actorID: string) =>
      ctx.kernel.host.readPorts((wired) => readRegistry().readByActor(wired, actorID)),
  });
}

test('it records the original agent once, under the installed assistant', async () => {
  const ctx = await setupTest();
  const first = await ctx.registerOriginal();
  const second = await ctx.registerOriginal();

  invariant('agentID' in first, 'the original agent was recorded');

  const read = await ctx.readByActor('assistant');

  expect({ first, second, read }).toStrictEqual({
    first: { kind: 'registered', agentID: expect.any(String) },
    second: { kind: 'kept', agentID: first.agentID },
    read: {
      kind: 'active',
      identity: {
        agentID: first.agentID,
        actor: { id: 'assistant', label: 'the assistant' },
        isOriginal: true,
        lifetime: null,
      },
      profile: {
        name: 'the assistant',
        persona: null,
        instructions: null,
        model: null,
        sharedMemory: true,
        version: 1,
      },
      access: { kind: 'distribution' },
    },
  });
});

test('it registers a new agent under an actor of its own, with no tools and no memory', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });
  const read = await ctx.readAgent(created.agentID);

  invariant(read.kind === 'active' && read.identity.lifetime, 'the new agent has a lifetime');

  expect({
    read,
    isOwnActor: !['owner', 'assistant'].includes(read.identity.actor.id),
    entry: ctx.readRegistry().directory.findActor(read.identity.actor.id),
  }).toStrictEqual({
    read: {
      kind: 'active',
      identity: {
        agentID: created.agentID,
        actor: { id: expect.any(String), label: 'Slate' },
        isOriginal: false,
        lifetime: { type: 'agents.lifetime', id: expect.any(String) },
      },
      profile: {
        name: 'Slate',
        persona: null,
        instructions: null,
        model: null,
        sharedMemory: false,
        version: 1,
      },
      access: { kind: 'listed', operations: [] },
    },
    isOwnActor: true,
    entry: {
      state: 'active',
      actor: read.identity.actor,
      lifetime: read.identity.lifetime,
    },
  });
});

test('it narrows an agent to the tools that are still permitted', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    tools: ['agents_list', 'shed_open'],
  });

  ctx.permitted.pop();

  const read = await ctx.readAgent(created.agentID);

  expect(read).toStrictEqual({
    kind: 'active',
    identity: {
      agentID: created.agentID,
      actor: { id: expect.any(String), label: 'Slate' },
      isOriginal: false,
      lifetime: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Slate',
      persona: null,
      instructions: null,
      model: null,
      sharedMemory: false,
      version: 1,
    },
    access: { kind: 'listed', operations: ['agents.list'] },
  });
});

test.each([
  ['the label of an installed actor', { name: 'The Assistant' }, { kind: 'name-taken' }],
  [
    'a tool that is not permitted',
    { name: 'Slate', tools: ['vault_open'] },
    {
      kind: 'unknown-tools',
      tools: ['vault_open'],
      available: ['agents_create', 'agents_list', 'shed_open'],
    },
  ],
])('it registers no agent for %s', async (_case, input, refusal) => {
  const ctx = await setupTest();
  const result = await ctx.owner.attempt('agents.create', input);
  const listed = await ctx.owner.act('agents.list', {});

  expect({ result, listed }).toStrictEqual({
    result: expect.objectContaining({ kind: 'refused', refusal }),
    listed: { agents: [] },
  });
});

test('it refuses a second agent with the name of an active one', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('agents.create', { name: 'Slate' });

  const result = await ctx.owner.attempt('agents.create', { name: 'slate' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'name-taken' } });
});

test.each([['agents_list'], ['shed_open']])(
  'it refuses an agent the tool %p that it may not use itself',
  async (tool) => {
    const ctx = await setupTest();

    const caller = ctx.kernel.host.capability({ id: 'assistant', label: 'the assistant' }, [
      'agents.create',
    ]);

    const result = await caller.act('agents.create', { name: 'Slate', tools: [tool] });

    expect(result).toMatchObject({
      kind: 'refused',
      refusal: { kind: 'beyond-your-access', tools: [tool] },
    });
  },
);

test('it registers no agent while a request waits, or once the user declines it', async () => {
  const ctx = await setupTest();

  ctx.hold('agents.create');

  await ctx.assistant.attempt('agents.create', { name: 'Slate', tools: ['agents_list'] });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'the request raised a card');

  const waiting = await ctx.owner.act('agents.list', {});

  await ctx.answerCard(card, { choice: 'decline' });

  const declined = await ctx.owner.act('agents.list', {});

  expect({ card: card.description, waiting, declined }).toStrictEqual({
    card: {
      sentence: 'Create an agent named Slate',
      fields: [
        { label: 'Shared memory', value: 'Off' },
        { label: 'May use', value: 'agents_list' },
      ],
      approveLabel: 'Create',
    },
    waiting: { agents: [] },
    declined: { agents: [] },
  });
});

test('it registers the agent once the user approves the request', async () => {
  const ctx = await setupTest();

  ctx.hold('agents.create');

  await ctx.assistant.attempt('agents.create', { name: 'Slate' });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'the request raised a card');

  await ctx.answerCard(card, { choice: 'approve' });

  const listed = await ctx.owner.act('agents.list', {});

  expect(listed).toStrictEqual({
    agents: [{ agentID: expect.any(String), name: 'Slate', state: 'active', isOriginal: false }],
  });
});

test('it clones an agent under a new actor with its words and model, and none of its access', async () => {
  const ctx = await setupTest();

  const source = await ctx.owner.act('agents.create', {
    name: 'Slate',
    persona: 'Dry and brief.',
    instructions: 'Give distances in miles.',
    model: 'pebble',
    memory: true,
    tools: ['agents_list'],
  });

  const clone = await ctx.owner.act('agents.clone', { sourceID: source.agentID, name: 'Rowan' });
  const sourceRead = await ctx.readAgent(source.agentID);
  const cloneRead = await ctx.readAgent(clone.agentID);

  invariant(sourceRead.kind === 'active' && cloneRead.kind === 'active', 'both are active');

  expect({
    profile: cloneRead.profile,
    access: cloneRead.access,
    isNewActor: cloneRead.identity.actor.id !== sourceRead.identity.actor.id,
  }).toStrictEqual({
    profile: {
      name: 'Rowan',
      persona: 'Dry and brief.',
      instructions: 'Give distances in miles.',
      model: 'pebble',
      sharedMemory: false,
      version: 1,
    },
    access: { kind: 'listed', operations: [] },
    isNewActor: true,
  });
});

test('it edits only what is given, under the same actor, at a new version', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('agents.create', {
    name: 'Slate',
    persona: 'Dry and brief.',
    model: 'pebble',
  });

  const before = await ctx.readAgent(created.agentID);

  invariant(before.kind === 'active' && before.identity.lifetime, 'the new agent is active');

  const edited = await ctx.owner.act('agents.edit', {
    agentID: created.agentID,
    version: 1,
    name: 'Flint',
    model: null,
  });

  const after = await ctx.readAgent(created.agentID);

  expect({
    edited,
    after,
    entry: ctx.readRegistry().directory.findActor(before.identity.actor.id),
  }).toStrictEqual({
    edited: { version: 2 },
    after: {
      kind: 'active',
      identity: { ...before.identity, actor: { id: before.identity.actor.id, label: 'Flint' } },
      profile: {
        name: 'Flint',
        persona: 'Dry and brief.',
        instructions: null,
        model: null,
        sharedMemory: false,
        version: 2,
      },
      access: { kind: 'listed', operations: [] },
    },
    entry: {
      state: 'active',
      actor: { id: before.identity.actor.id, label: 'Flint' },
      lifetime: before.identity.lifetime,
    },
  });
});

test.each([
  ['a change made from an older version', { version: 2 }, { kind: 'stale', current: 1 }],
  ['a change that changes nothing', { version: 1, name: 'Slate' }, { kind: 'unchanged' }],
])('it refuses %s', async (_case, input, refusal) => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });
  const result = await ctx.owner.attempt('agents.edit', { agentID: created.agentID, ...input });

  expect(result).toMatchObject({ kind: 'refused', refusal });
});

test('it sets none of the original agent in the registry, so its name stays that of its actor', async () => {
  const ctx = await setupTest();
  const original = await ctx.registerOriginal();

  invariant('agentID' in original, 'the original agent was recorded');

  const result = await ctx.owner.attempt('agents.edit', {
    agentID: original.agentID,
    version: 1,
    name: 'Wren',
    persona: 'Dry and brief.',
    model: 'pebble',
    tools: ['agents_list'],
  });

  const listed = await ctx.owner.act('agents.list', {});

  expect({ result, listed }).toStrictEqual({
    result: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'original-agent', fields: ['name', 'persona', 'model', 'tools'] },
    }),
    listed: {
      agents: [
        {
          agentID: expect.any(String),
          name: 'the assistant',
          state: 'active',
          isOriginal: true,
        },
      ],
    },
  });
});

type OwnerOperation =
  | 'agents.read'
  | 'agents.edit'
  | 'agents.retire'
  | 'agents.restore'
  | 'agents.forget';

test.each<[OwnerOperation, object]>([
  ['agents.read', {}],
  ['agents.edit', { version: 1, name: 'Flint' }],
  ['agents.retire', {}],
  ['agents.restore', {}],
  ['agents.forget', {}],
])('it keeps %s for the user alone', async (operation, input) => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });
  const result = await ctx.assistant.attempt(operation, { agentID: created.agentID, ...input });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'only-owner' } });
});

test('it keeps cloning for the user alone', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });

  const result = await ctx.assistant.attempt('agents.clone', {
    sourceID: created.agentID,
    name: 'Rowan',
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'only-owner' } });
});

test('it ends the work of a retired agent and keeps its actor', async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });
  const read = await ctx.readAgent(created.agentID);

  invariant(read.kind === 'active' && read.identity.lifetime, 'the new agent has a lifetime');

  const working = ctx.kernel.host.capability(
    { id: 'assistant', label: 'the assistant' },
    ['agents.list'],
    { cause: [read.identity.lifetime] },
  );

  await ctx.owner.act('agents.retire', { agentID: created.agentID });

  const afterwards = await working.act('agents.list', {});
  const retired = await ctx.readAgent(created.agentID);
  const asAssistant = await ctx.assistant.act('agents.list', {});
  const asOwner = await ctx.owner.act('agents.list', {});

  expect({
    afterwards,
    retired,
    entry: ctx.readRegistry().directory.findActor(read.identity.actor.id),
    asAssistant,
    asOwner,
  }).toStrictEqual({
    afterwards: expect.objectContaining({ kind: 'revoked' }),
    retired: { kind: 'retired', identity: read.identity },
    entry: { state: 'retired', actor: read.identity.actor },
    asAssistant: { agents: [] },
    asOwner: {
      agents: [{ agentID: created.agentID, name: 'Slate', state: 'retired', isOriginal: false }],
    },
  });
});

test('it refuses to retire the original agent', async () => {
  const ctx = await setupTest();
  const original = await ctx.registerOriginal();

  invariant('agentID' in original, 'the original agent was recorded');

  const result = await ctx.owner.attempt('agents.retire', { agentID: original.agentID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'keeps-original' } });
});

test("it refuses the user's forget of an agent, so its identity stays", async () => {
  const ctx = await setupTest();
  const created = await ctx.owner.act('agents.create', { name: 'Slate' });

  const result = await ctx.kernel.capability().act('kernel.forget', {
    subject: { type: 'agents.agent', id: created.agentID },
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { code: 'never-forgotten' } });
});

test('it rebuilds each agent and its actor at the next start', async () => {
  const ctx = await setupTest();
  const slate = await ctx.owner.act('agents.create', { name: 'Slate', tools: ['agents_list'] });
  const rowan = await ctx.owner.act('agents.create', { name: 'Rowan' });

  await ctx.owner.act('agents.retire', { agentID: rowan.agentID });

  const actorsBefore = ctx.readRegistry().directory.listActors();

  const slateBefore = await ctx.readAgent(slate.agentID);

  await ctx.restart();

  const actorsAfter = ctx.readRegistry().directory.listActors();

  const slateAfter = await ctx.readAgent(slate.agentID);

  expect({ actorsAfter, slateAfter }).toStrictEqual({
    actorsAfter: actorsBefore,
    slateAfter: slateBefore,
  });

  expect(actorsAfter.map((entry) => [entry.actor.label, entry.state])).toStrictEqual([
    ['Slate', 'active'],
    ['Rowan', 'retired'],
  ]);
});

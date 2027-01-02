import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { agents } from './agents.ts';
import type { AgentAccount, PermittedTool } from './types.ts';

async function setupTest() {
  const accounts: AgentAccount[] = [];
  const tools: PermittedTool[] = [];
  const current: { registry?: ReturnType<typeof agents> } = {};

  const distribution = await startTestDistribution((given) => {
    const owner = given.owner;

    const registry = agents({
      actors: given.ports,
      accounts: { types: ['workshop.account'], list: () => Promise.resolve(accounts) },
      pickSkills: () => Promise.resolve({ kind: 'found' }),
      parsePlaces: (places) => ({ kind: 'parsed', places }),
      collectWiderPlaces: (asked, held) => asked.filter((place) => !held.includes(place)),
      canGrant: (actor) => actor.id === owner.id,
      canInspect: (actor) => actor.id === owner.id,
      reservedNames: [owner.label],
      listPermitted: () => tools,
      keptOperations: [],
    });

    current.registry = registry;

    return { features: [registry.feature] as const };
  });

  const registry = current.registry;

  invariant(registry !== undefined, 'the registry is running');

  return {
    accounts,
    tools,
    owner: distribution.owner,

    // Gives a new agent a second version with this body, as an earlier release stored it.
    writeStoredBody: (agentID: string, body: JsonObject) =>
      distribution.kernel.write(registry.feature, (tx) =>
        tx.append({
          kind: 'agents.agent-edited',
          subject: { type: 'agents.agent', id: agentID },
          clear: { versions: { change: 'edit', version: 2 } },
          payload: { body },
        }),
      ),
    chooseAgent: async () => {
      const agent = await distribution.owner.act('agents.create', { name: 'Alder' });

      await distribution.owner.act('agents.choose-default', { agentID: agent.agentID });

      return agent;
    },
    readDefault: () => distribution.kernel.host.readPorts(registry.readDefault),
    readAgent: (agentID: string) =>
      distribution.kernel.host.readPorts((wired) => registry.readAgent(wired, agentID)),
  };
}

test('it lists the tools withheld from an agent beside the tools it keeps', async () => {
  const ctx = await setupTest();

  ctx.tools.push(
    { operation: 'workshop.share', toolName: 'workshop_share' },
    { operation: 'workshop.read', toolName: 'workshop_read' },
  );

  const agent = await ctx.owner.act('agents.create', {
    name: 'Saffron',
    tools: ['workshop_read', 'workshop_share'],
  });

  await ctx.writeStoredBody(agent.agentID, {
    name: 'Saffron',
    persona: null,
    instructions: null,
    model: null,
    sharedMemory: true,
    operations: ['workshop.read'],
    withheldOperations: ['workshop.share'],
  });

  const listed = await ctx.owner.act('agents.list', {});

  const selected = listed.agents.find((item) => item.agentID === agent.agentID);

  expect(selected).toMatchObject({
    tools: ['workshop_read'],
    withheldOperations: ['workshop.share'],
  });
});

test('it registers the first agent without selecting a default', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('agents.create', { name: 'Heather' });

  const selected = await ctx.readDefault();

  expect(selected).toBeNull();
});

test('it refuses to retire the explicitly chosen default and keeps it active', async () => {
  const ctx = await setupTest();
  const registration = await ctx.chooseAgent();

  const agentID = registration.agentID;

  const retired = await ctx.owner.attempt('agents.retire', { agentID });
  const selected = await ctx.readDefault();
  const agent = await ctx.readAgent(agentID);

  expect({ retired, selected, state: agent.kind }).toStrictEqual({
    retired: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'keeps-default' },
      sentence: 'Choose another default agent before retiring this one.',
    },
    selected: agentID,
    state: 'active',
  });
});

test('it refuses to retire the chosen replacement default and keeps it active', async () => {
  const ctx = await setupTest();

  await ctx.chooseAgent();

  const created = await ctx.owner.act('agents.create', { name: 'Flint' });

  const agentID = created.agentID;

  await ctx.owner.act('agents.choose-default', { agentID });

  const retired = await ctx.owner.attempt('agents.retire', { agentID });
  const selected = await ctx.readDefault();
  const agent = await ctx.readAgent(agentID);

  expect({ retired, selected, state: agent.kind }).toStrictEqual({
    retired: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'keeps-default' },
      sentence: 'Choose another default agent before retiring this one.',
    },
    selected: agentID,
    state: 'active',
  });
});

test('it keeps omitted settings when you rename an agent', async () => {
  const ctx = await setupTest();

  ctx.accounts.push({ type: 'workshop.account', id: 'bench-1', name: 'Work bench' });
  ctx.tools.push({ operation: 'kiln.inspect', toolName: 'kiln_inspect' });

  const created = await ctx.owner.act('agents.create', {
    name: 'Flint',
    model: 'careful',
    memory: false,
    tools: ['kiln_inspect'],
    accounts: ['Work bench'],
    skills: ['shaping'],
    places: ['host workshop.example'],
  });

  const agentID = created.agentID;

  await ctx.owner.act('agents.edit', { agentID, name: 'Opal' });

  const agent = await ctx.readAgent(agentID);

  expect(agent).toStrictEqual({
    kind: 'active',
    identity: {
      agentID,
      actor: { id: expect.any(String), label: 'Opal' },

      grant: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Opal',
      persona: null,
      instructions: null,
      model: 'careful',
      hasMemory: false,
      accounts: [{ type: 'workshop.account', id: 'bench-1' }],
      skills: ['shaping'],
      places: ['host workshop.example'],
      version: 2,
    },
    access: { kind: 'listed', operations: ['kiln.inspect'] },
  });
});

test('it restores default settings when you explicitly clear the limits and model', async () => {
  const ctx = await setupTest();

  ctx.tools.push({ operation: 'kiln.inspect', toolName: 'kiln_inspect' });

  const created = await ctx.owner.act('agents.create', {
    name: 'Flint',
    model: 'careful',
    memory: false,
    tools: [],
    accounts: [],
    skills: [],
    places: ['host workshop.example'],
  });

  const agentID = created.agentID;

  await ctx.owner.act('agents.edit', {
    agentID,
    model: null,
    memory: true,
    tools: null,
    accounts: null,
    skills: null,
    places: null,
  });

  const agent = await ctx.readAgent(agentID);

  expect(agent).toStrictEqual({
    kind: 'active',
    identity: {
      agentID,
      actor: { id: expect.any(String), label: 'Flint' },

      grant: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Flint',
      persona: null,
      instructions: null,
      model: null,
      hasMemory: true,
      accounts: null,
      skills: null,
      places: null,
      version: 2,
    },
    access: { kind: 'distribution' },
  });
});

test('it lets you give an agent empty grants in place of the defaults', async () => {
  const ctx = await setupTest();

  ctx.tools.push({ operation: 'kiln.inspect', toolName: 'kiln_inspect' });

  const created = await ctx.owner.act('agents.create', { name: 'Flint' });

  const agentID = created.agentID;

  await ctx.owner.act('agents.edit', { agentID, tools: [], accounts: [], skills: [], places: [] });

  const agent = await ctx.readAgent(agentID);

  expect(agent).toStrictEqual({
    kind: 'active',
    identity: {
      agentID,
      actor: { id: expect.any(String), label: 'Flint' },

      grant: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Flint',
      persona: null,
      instructions: null,
      model: null,
      hasMemory: true,
      accounts: [],
      skills: [],
      places: [],
      version: 2,
    },
    access: { kind: 'listed', operations: [] },
  });
});

test('it gives an agent an empty tool grant when you create it with no tools', async () => {
  const ctx = await setupTest();

  ctx.tools.push({ operation: 'kiln.inspect', toolName: 'kiln_inspect' });

  const created = await ctx.owner.act('agents.create', { name: 'Flint', tools: [] });
  const agent = await ctx.readAgent(created.agentID);

  expect(agent).toStrictEqual({
    kind: 'active',
    identity: {
      agentID: created.agentID,
      actor: { id: expect.any(String), label: 'Flint' },

      grant: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Flint',
      persona: null,
      instructions: null,
      model: null,
      hasMemory: true,
      accounts: null,
      skills: null,
      places: null,
      version: 1,
    },
    access: { kind: 'listed', operations: [] },
  });
});

test('it copies restricted settings when you clone an agent', async () => {
  const ctx = await setupTest();

  ctx.accounts.push({ type: 'workshop.account', id: 'bench-1', name: 'Work bench' });

  ctx.tools.push(
    { operation: 'kiln.inspect', toolName: 'kiln_inspect' },
    { operation: 'kiln.adjust', toolName: 'kiln_adjust' },
  );

  const source = await ctx.owner.act('agents.create', {
    name: 'Flint',
    persona: 'Help potters.',
    instructions: 'Check the temperature first.',
    model: 'careful',
    memory: false,
    tools: ['kiln_inspect'],
    accounts: ['Work bench'],
    skills: [],
    places: ['host workshop.example'],
  });

  const clone = await ctx.owner.act('agents.clone', { agentID: source.agentID, name: 'Opal' });
  const agent = await ctx.readAgent(clone.agentID);

  expect(agent).toStrictEqual({
    kind: 'active',
    identity: {
      agentID: clone.agentID,
      actor: { id: expect.any(String), label: 'Opal' },

      grant: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Opal',
      persona: 'Help potters.',
      instructions: 'Check the temperature first.',
      model: 'careful',
      hasMemory: false,
      accounts: [{ type: 'workshop.account', id: 'bench-1' }],
      skills: [],
      places: ['host workshop.example'],
      version: 1,
    },
    access: { kind: 'listed', operations: ['kiln.inspect'] },
  });
});

test('it keeps default tools for a renamed agent and its clone as the catalog grows', async () => {
  const ctx = await setupTest();

  ctx.tools.push({ operation: 'kiln.inspect', toolName: 'kiln_inspect' });

  const source = await ctx.owner.act('agents.create', { name: 'Flint' });
  const clone = await ctx.owner.act('agents.clone', { agentID: source.agentID, name: 'Opal' });

  await ctx.owner.act('agents.edit', { agentID: source.agentID, name: 'Jasper' });

  ctx.tools.push({ operation: 'kiln.adjust', toolName: 'kiln_adjust' });

  const listed = await ctx.owner.act('agents.list', {});

  expect(listed).toStrictEqual({
    defaultAgentID: null,
    availableTools: ['kiln_inspect', 'kiln_adjust'],
    agents: [
      {
        agentID: source.agentID,
        shortID: expect.any(String),
        name: 'Jasper',
        state: 'active',
        model: null,
        memory: true,
        tools: ['kiln_inspect', 'kiln_adjust'],
        usesDefaultTools: true,
        pendingApprovals: [],
      },
      {
        agentID: clone.agentID,
        shortID: expect.any(String),
        name: 'Opal',
        state: 'active',
        model: null,
        memory: true,
        tools: ['kiln_inspect', 'kiln_adjust'],
        usesDefaultTools: true,
        pendingApprovals: [],
      },
    ],
  });
});

test('it replaces the default grant with named tools when memory is off', async () => {
  const ctx = await setupTest();

  ctx.tools.push(
    { operation: 'workshop.recall', toolName: 'workshop_recall' },
    { operation: 'workshop.record', toolName: 'workshop_record' },
    { operation: 'workshop.list', toolName: 'workshop_list' },
  );

  const created = await ctx.owner.act('agents.create', {
    name: 'Flint',
    memory: false,
  });

  const agentID = created.agentID;

  await ctx.owner.act('agents.edit', {
    agentID,
    memory: false,
    tools: ['workshop_recall', 'workshop_record'],
  });

  const agent = await ctx.readAgent(agentID);

  expect(agent).toStrictEqual({
    kind: 'active',
    identity: {
      agentID,
      actor: { id: expect.any(String), label: 'Flint' },

      grant: { type: 'agents.lifetime', id: expect.any(String) },
    },
    profile: {
      name: 'Flint',
      persona: null,
      instructions: null,
      model: null,
      hasMemory: false,
      accounts: null,
      skills: null,
      places: null,
      version: 2,
    },
    access: { kind: 'listed', operations: ['workshop.recall', 'workshop.record'] },
  });
});

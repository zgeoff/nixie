import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { agents } from '../agents.ts';

async function setupTest(ask: boolean) {
  const ports = createKernelPorts();
  const issuer = { id: 'issuer', label: 'Issuer' };
  const other = { id: 'reader', label: 'Reader' };

  const registry = agents({
    actors: ports,
    accounts: { types: [], list: () => Promise.resolve([]) },
    pickSkills: () => Promise.resolve({ kind: 'found' }),
    parsePlaces: (places) => ({ kind: 'parsed', places }),
    collectWiderPlaces: (asked, held) => asked.filter((place) => !held.includes(place)),
    canGrant: (actor) => actor.id === issuer.id,
    canInspect: () => true,
    listPermitted: () => [
      { operation: 'agents.create', toolName: 'agents_create' },
      { operation: 'agents.clone', toolName: 'agents_clone' },
      { operation: 'agents.edit', toolName: 'agents_edit' },
    ],
    keptOperations: [],
    ...(ask ? { creationApproval: { questionLimitMs: 10_000 } } : {}),
  });

  const kernel = await startTestHost({
    actors: [issuer, other],
    features: [registry.feature],
    ports,
    findGrant: registry.directory.findGrant,
    authority: { questionAccess: () => 'answer' },
    policy: registry.guardPolicy(() =>
      Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } }),
    ),
  });

  const created = await kernel.capability().act('agents.create', {
    name: 'Cedar',
    tools: ['agents_create', 'agents_clone', 'agents_edit'],
  });

  invariant(created.kind === 'done');

  const agentID = created.value.agentID;

  const read = await kernel.host.readPorts((wired) => registry.readAgent(wired, agentID));

  invariant(read.kind === 'active');

  const agent = kernel.host.capability(read.identity.actor, [
    'agents.create',
    'agents.clone',
    'agents.edit',
  ]);

  return {
    agent,
    agentID,
    registry,
    other: kernel.host.capability(other, ['kernel.questions', 'kernel.answer']),
  };
}

test('it refuses an unapproved grant even if the caller leaves tools out', async () => {
  const ctx = await setupTest(false);
  const created = await ctx.agent.act('agents.create', { name: 'Rush' });
  const cloned = await ctx.agent.act('agents.clone', { agentID: ctx.agentID, name: 'Pear' });
  const edited = await ctx.agent.act('agents.edit', { agentID: ctx.agentID, tools: null });

  expect({
    created: created.kind,
    cloned: cloned.kind,
    edited: edited.kind,
    count: ctx.registry.directory.listAgents().length,
  }).toStrictEqual({ created: 'denied', cloned: 'denied', edited: 'denied', count: 1 });
});

test('it checks the answerer can grant access before creating an agent', async () => {
  const ctx = await setupTest(true);
  const asked = await ctx.agent.act('agents.create', { name: 'Rush' });

  invariant(asked.kind === 'asked');

  const listed = await ctx.other.act('kernel.questions', { questionID: asked.questionID });

  invariant(listed.kind === 'done');

  const card = listed.value[0]?.description;

  invariant(card?.kind === 'drawn');

  await ctx.other.act('kernel.answer', {
    questionID: asked.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  expect(ctx.registry.directory.listAgents().map((entry) => entry.name)).toStrictEqual(['Cedar']);
});

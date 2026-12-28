import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Actor, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { agents } from '../agents.ts';

type ShedOperation = 'shed.open' | 'shed.close' | 'shed.peek' | 'shed.recall' | 'shed.sell';

async function setupTest() {
  const owner = { id: 'owner', label: 'you' };
  const assistant = { id: 'assistant', label: 'the assistant' };

  const registry = agents({
    isOwner: (actor) => actor.id === owner.id,
    ownerName: 'Kit',
    originalActor: assistant,
    installedActors: [owner, assistant],
    listPermitted: () => [
      { operation: 'shed.open', toolName: 'shed_open', covers: ['shed.close'] },
      { operation: 'shed.recall', toolName: 'shed_recall' },
      { operation: 'shed.sell', toolName: 'shed_sell' },
    ],
    keptOperations: ['shed.peek'],
    memoryOperations: ['shed.recall'],
  });

  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const buildChange = (description: string) =>
    kit.operation({
      description,
      input: z.object({}),
      output: z.object({}),
      impact: () => ({
        changesData: true,
        undoable: true,
        destinations: [],
        widensAccess: false,
      }),
      describe: () => ({ sentence: description, fields: [] }),
      apply: () => done({}),
    });

  const shed = kit.feature({
    operations: {
      'shed.open': buildChange('Open the shed'),
      'shed.close': buildChange('Close the shed'),
      'shed.peek': buildChange('Peek into the shed'),
      'shed.recall': buildChange('Recall what the shed holds'),
      'shed.sell': buildChange('Sell the shed'),
    },
  });

  const testHost = await startTestHost({
    features: [registry.feature, shed],
    actors: [owner, assistant],
    findActor: registry.directory.findActor,
    policy: registry.guardPolicy(() =>
      Promise.resolve({ kind: 'allow', reason: { text: 'the test policy', credits: [] } }),
    ),
  });

  const you = testHost.host.capability(owner, ['agents.create', 'agents.edit']);

  return {
    actInShed: async (
      actor: Actor,
      operation: ShedOperation,
      cause: readonly SubjectRef[] = [],
    ) => {
      const working = testHost.host.capability(actor, [operation], { cause });

      const result = await working.act(operation, {});

      return result.kind === 'denied' ? result.reason.text : result.kind;
    },
    assistant,
    you,

    // A new agent with these tools.
    createAgent: async (tools: readonly string[], memory = false) => {
      const created = await you.act('agents.create', { name: 'Slate', tools: [...tools], memory });

      invariant(created.kind === 'done', () => `the create ended ${JSON.stringify(created)}`);

      const read = await testHost.host.readPorts((wired) =>
        registry.readAgent(wired, created.value.agentID),
      );

      invariant(read.kind === 'active' && read.identity.lifetime, 'the new agent is active');

      return {
        agentID: created.value.agentID,
        actor: read.identity.actor,
        lifetime: read.identity.lifetime,
      };
    },
  };
}

test.each([
  ['a tool it was given', 'shed.open', 'done'],
  ['what comes with a tool it was given', 'shed.close', 'done'],
  ['what every agent keeps', 'shed.peek', 'done'],
  ['a tool it was not given', 'shed.sell', "it is not among the agent's tools"],
] as const)('it holds an agent to its profile for %s', async (_name, operation, expected) => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent(['shed_open']);
  const outcome = await ctx.actInShed(agent.actor, operation);

  expect(outcome).toBe(expected);
});

test('it keeps the shared memory from an agent whose memory you turn off', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent(['shed_recall'], true);

  await ctx.you.act('agents.edit', { agentID: agent.agentID, version: 1, memory: false });

  const outcome = await ctx.actInShed(agent.actor, 'shed.recall');

  expect(outcome).toBe('the agent has no shared memory');
});

test.each([
  ['a tool the agent has', 'shed.open', 'done'],
  ['a tool the agent lacks', 'shed.sell', "it is not among the agent's tools"],
] as const)(
  'it holds what the assistant runs for an agent to the profile, for %s',
  async (_name, operation, expected) => {
    const ctx = await setupTest();
    const agent = await ctx.createAgent(['shed_open']);
    const outcome = await ctx.actInShed(ctx.assistant, operation, [agent.lifetime]);

    expect(outcome).toBe(expected);
  },
);

test("it leaves the installed assistant to the distribution's policy", async () => {
  const ctx = await setupTest();
  const outcome = await ctx.actInShed(ctx.assistant, 'shed.sell');

  expect(outcome).toBe('done');
});

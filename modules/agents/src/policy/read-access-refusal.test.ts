import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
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
    creationQuestionLimitMs: 500,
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

  const you = testHost.host.capability(owner, ['agents.create']);

  return {
    actInShed: async (actor: Actor, operation: ShedOperation) => {
      const result = await testHost.host.capability(actor, [operation]).act(operation, {});

      return result.kind === 'denied' ? result.reason.text : result.kind;
    },
    assistant,

    // The actor of a new agent with these tools and no shared memory.
    createAgent: async (tools: readonly string[]) => {
      const created = await you.act('agents.create', { name: 'Slate', tools: [...tools] });

      invariant(created.kind === 'done', () => `the create ended ${JSON.stringify(created)}`);

      const read = await testHost.host.readPorts((wired) =>
        registry.readAgent(wired, created.value.agentID),
      );

      invariant(read.kind === 'active', 'the new agent is active');

      return read.identity.actor;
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
  const outcome = await ctx.actInShed(agent, operation);

  expect(outcome).toBe(expected);
});

test('it keeps the shared memory from an agent with memory off, a tool it was given included', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent(['shed_recall']);
  const outcome = await ctx.actInShed(agent, 'shed.recall');

  expect(outcome).toBe('the agent has no shared memory');
});

test("it leaves the installed assistant to the distribution's policy", async () => {
  const ctx = await setupTest();
  const outcome = await ctx.actInShed(ctx.assistant, 'shed.sell');

  expect(outcome).toBe('done');
});

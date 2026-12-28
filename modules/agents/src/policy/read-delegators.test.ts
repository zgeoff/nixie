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
      listPermitted: () => [],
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
    // A new agent with the actor it acts as and the subject that its work carries.
    createAgent: async () => {
      const created = await ctx.owner.act('agents.create', { name: 'Slate' });

      const read = await ctx.kernel.host.readPorts((wired) =>
        readRegistry().readAgent(wired, created.agentID),
      );

      invariant(read.kind === 'active' && read.identity.lifetime, 'the new agent is active');

      return { actor: read.identity.actor, lifetime: read.identity.lifetime };
    },
    readDelegators: (asked: Parameters<ReturnType<typeof agents>['readDelegators']>[1]) =>
      ctx.kernel.host.readPorts((wired) => readRegistry().readDelegators(wired, asked)),
  });
}

test('it names the agent that another actor does the work for', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent();

  const cause = [{ type: 'threads.thread', id: 'script' } as const, agent.lifetime];

  const delegators = await ctx.readDelegators({
    actor: { id: 'assistant' },
    cause,
  });

  expect(delegators).toStrictEqual([{ actor: agent.actor, cause }]);
});

test('it names nobody for the work that an agent does itself', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent();
  const delegators = await ctx.readDelegators({ actor: agent.actor, cause: [agent.lifetime] });

  expect(delegators).toStrictEqual([]);
});

test("it names nobody for work that carries no agent's lifetime", async () => {
  const ctx = await setupTest();

  await ctx.createAgent();

  const delegators = await ctx.readDelegators({
    actor: { id: 'assistant' },
    cause: [{ type: 'threads.thread', id: 'conversation' }],
  });

  expect(delegators).toStrictEqual([]);
});

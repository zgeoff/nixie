import { expect, test } from 'bun:test';
import type { Actor, SubjectRef } from '@heynixie/kernel';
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
      creationQuestionLimitMs: 500,
    });

    current.value = registry;

    return { features: [registry.feature] as const };
  });

  const readRegistry = () => {
    invariant(current.value, 'the feature started');

    return current.value;
  };

  const readAgent = async (agentID: string) => {
    const read = await ctx.kernel.host.readPorts((wired) =>
      readRegistry().readAgent(wired, agentID),
    );

    invariant(read.kind !== 'missing', 'the agent is registered');

    return read.identity;
  };

  return {
    owner: ctx.owner,
    registerOriginal: () =>
      ctx.kernel.host.writePorts((wired) => readRegistry().registerOriginal(wired)),
    createAgent: async () => {
      const created = await ctx.owner.act('agents.create', { name: 'Slate' });

      return readAgent(created.agentID);
    },
    readCallers: (actor: Actor, cause: readonly SubjectRef[] = []) =>
      ctx.kernel.host.readPorts((wired) => readRegistry().readCallers(wired, { actor, cause })),
  };
}

test("it holds an added agent to the installed assistant, without the agent's own subject", async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent();

  const callers = await ctx.readCallers(agent.actor, [
    { type: 'shed.visit', id: 'visit-1' },
    { type: 'agents.agent', id: agent.agentID },
  ]);

  expect(callers).toStrictEqual([
    {
      actor: { id: 'assistant', label: 'the assistant' },
      cause: [{ type: 'shed.visit', id: 'visit-1' }],
    },
  ]);
});

test('it names no caller for the installed assistant', async () => {
  const ctx = await setupTest();

  await ctx.registerOriginal();

  const callers = await ctx.readCallers({ id: 'assistant', label: 'the assistant' });

  expect(callers).toStrictEqual([]);
});

test('it names no caller for an actor the registry does not hold', async () => {
  const ctx = await setupTest();
  const callers = await ctx.readCallers({ id: 'the-web-feature', label: 'web' });

  expect(callers).toStrictEqual([]);
});

test('it resolves no caller for a retired agent', async () => {
  const ctx = await setupTest();
  const agent = await ctx.createAgent();

  await ctx.owner.act('agents.retire', { agentID: agent.agentID });

  const callers = await ctx.readCallers(agent.actor);

  expect(callers).toBeNull();
});

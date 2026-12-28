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
      creationQuestionLimitMs: 500,
    });

    current.value = registry;

    return { features: [registry.feature] as const };
  });

  const readRegistry = () => {
    invariant(current.value, 'the feature started');

    return current.value;
  };

  await ctx.kernel.host.writePorts((wired) => readRegistry().registerOriginal(wired));

  return Object.assign(ctx, {
    readCeiling: (actorID: string) =>
      ctx.kernel.host.readPorts((wired) => readRegistry().readCeiling(wired, actorID)),
    createAgentActorID: async () => {
      await ctx.owner.act('agents.create', { name: 'Slate' });

      const [entry] = readRegistry().directory.listActors();

      invariant(entry, 'the new agent is listed');

      return entry.actor.id;
    },
  });
}

test('it binds an added agent by the rules of the installed assistant', async () => {
  const ctx = await setupTest();
  const actorID = await ctx.createAgentActorID();
  const ceiling = await ctx.readCeiling(actorID);

  expect(ceiling).toBe('assistant');
});

test.each(['assistant', 'owner', 'nobody'])('it binds %s by nobody else', async (actorID) => {
  const ctx = await setupTest();
  const ceiling = await ctx.readCeiling(actorID);

  expect(ceiling).toBeNull();
});

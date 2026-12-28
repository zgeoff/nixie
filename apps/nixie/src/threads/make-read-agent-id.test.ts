import { expect, onTestFinished, test } from 'bun:test';
import { agents } from '@heynixie/agents';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { makeReadAgentID } from './make-read-agent-id.ts';

async function setupTest() {
  const assistant = { id: 'assistant', label: 'the assistant' };

  const registry = agents({
    isOwner: (actor) => actor.id === 'owner',
    ownerName: 'Kit',
    originalActor: assistant,
    installedActors: [assistant],
    listPermitted: () => [],
    keptOperations: [],
    memoryOperations: [],
    creationQuestionLimitMs: 500,
  });

  const host = await startTestHost({
    features: [registry.feature],
    actors: [{ id: 'owner', label: 'you' }, assistant],
  });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const readAgentID = makeReadAgentID({
    assistantID: 'assistant',
    readByActor: registry.readByActor,
  });

  return {
    registerOriginal: () => host.host.writePorts((wired) => registry.registerOriginal(wired)),
    readAgentID: () => host.host.readPorts((wired) => readAgentID(wired)),
  };
}

test("it reads the registry's ID for the assistant, which is no actor ID", async () => {
  const ctx = await setupTest();
  const original = await ctx.registerOriginal();

  invariant(original.kind === 'registered', `the original ended ${original.kind}`);

  const agentID = await ctx.readAgentID();

  expect({ agentID, isActorID: agentID === 'assistant' }).toStrictEqual({
    agentID: original.agentID,
    isActorID: false,
  });
});

test('it reads no agent ID before the assistant is registered', async () => {
  const ctx = await setupTest();
  const agentID = await ctx.readAgentID();

  expect(agentID).toBeNull();
});

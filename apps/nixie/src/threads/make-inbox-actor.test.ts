import { expect, onTestFinished, test } from 'bun:test';
import { agents } from '@heynixie/agents';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { makeInboxActor } from './make-inbox-actor.ts';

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

  const original = await host.host.writePorts((wired) => registry.registerOriginal(wired));

  invariant(original.kind === 'registered', `the original ended ${original.kind}`);

  return {
    agentID: original.agentID,

    // Who the step of a thread acts as, with one inbox that holds the agent given.
    readActor: (threadID: string, heldAgentID: string) => {
      const held = { agentID: heldAgentID, isBlind: false };

      const readActor = makeInboxActor({
        assistantID: 'assistant',
        isInboxID: (id) => id.startsWith('inbox'),
        readInbox: (_wired, inboxID) => {
          const inbox = inboxID === 'inbox-held' ? held : null;

          return Promise.resolve(inbox);
        },
        readAgent: registry.readAgent,
      });

      return host.host.readPorts((wired) => readActor(wired, threadID, []));
    },
  };
}

test("it acts in an inbox as the actor of the inbox's agent", async () => {
  const ctx = await setupTest();
  const actorID = await ctx.readActor('inbox-held', ctx.agentID);

  expect(actorID).toBe('assistant');
});

test('it acts as nobody in an inbox whose agent the registry has never held', async () => {
  const ctx = await setupTest();
  const actorID = await ctx.readActor('inbox-held', 'assistant');

  expect(actorID).toBeNull();
});

test('it acts as nobody in an inbox that is unknown', async () => {
  const ctx = await setupTest();
  const actorID = await ctx.readActor('inbox-gone', ctx.agentID);

  expect(actorID).toBeNull();
});

test('it acts as the assistant on a thread that is no inbox', async () => {
  const ctx = await setupTest();
  const actorID = await ctx.readActor('task-1', 'nobody');

  expect(actorID).toBe('assistant');
});

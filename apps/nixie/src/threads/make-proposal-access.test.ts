import { expect, onTestFinished, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeProposalAccess } from './make-proposal-access.ts';

async function setupTest() {
  const host = await startTestHost({ features: [] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const mayInspect = makeProposalAccess({
    userIDs: ['user'],
    hasStartedTask: (_wired, askingID, taskID) =>
      Promise.resolve(askingID === 'inbox-check' && taskID === 'ferries'),
  });

  return {
    probe: (actorID: string, askingID: string | null) =>
      host.host.readPorts((wired) =>
        mayInspect(
          wired,
          {
            actor: { id: actorID, label: actorID },
            cause: askingID === null ? [] : [{ type: 'threads.thread', id: askingID }],
          },
          { type: 'tasks.task', id: 'ferries' },
        ),
      ),
  };
}

test.each([
  ['to the user', 'user', null, true],
  ['to no other work outside a thread', 'service', null, false],
  ['to the check that asked for the task', 'assistant', 'inbox-check', true],
  ['to no main chat that did not ask for it', 'assistant', 'conversation', false],
  ["to nobody more for the user's ID on work in a thread", 'user', 'conversation', false],
])("it shows a task's proposals %s", async (_scenario, actorID, askingID, expected) => {
  const ctx = await setupTest();
  const isShown = await ctx.probe(actorID, askingID);

  expect(isShown).toBe(expected);
});

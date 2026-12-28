import { expect, onTestFinished, test } from 'bun:test';
import type { AgentModel } from '@heynixie/agent';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeThreadModels } from './make-thread-models.ts';

async function setupTest() {
  const host = await startTestHost({ features: [], actors: [{ id: 'owner', label: 'you' }] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  // The choice that each look for a model was made with.
  const taken: unknown[] = [];

  const usual: AgentModel<never> = {
    readModel: (_wired, asked) => {
      taken.push(asked.inTurn);

      return Promise.resolve({ kind: 'model', provider: null, text: 'No model is chosen yet.' });
    },
  };

  const offers = { isOffered: true };

  // Every inbox here has a model set for it.
  const model = makeThreadModels(
    (_wired, inboxID) =>
      Promise.resolve({
        inboxID,
        threadID: 'fares',
        membershipID: 'membership-1',
        assignmentID: null,
        agentID: 'agent-1',
        kind: 'check',
        isFollowUp: false,
        isBlind: false,
        returnTo: null,
        report: null,
        model: { provider: 'shed', model: 'orchard-small' },
      }),
    () => Promise.resolve(offers.isOffered),
  )(usual);

  return {
    withdrawModel: () => {
      offers.isOffered = false;
    },
    readTaken: async (asked: Parameters<AgentModel<never>['readModel']>[1]) => {
      await host.host.readPorts((wired) => model.readModel(wired, asked));

      return taken.at(-1);
    },
  };
}

test.each([
  {
    turn: 'a new turn of a thread on the model set for it, at its usual effort',
    asked: { feature: 'conversation', threadID: 'conversation-inbox/a' },
    taken: { provider: 'shed', model: 'orchard-small', effort: '' },
  },
  {
    turn: 'a turn under way on the model it began with',
    asked: {
      feature: 'conversation',
      threadID: 'conversation-inbox/a',
      inTurn: { provider: 'home', model: 'orchard-large', effort: 'medium' },
    },
    taken: { provider: 'home', model: 'orchard-large', effort: 'medium' },
  },
  {
    turn: "a task on the tasks' own choice",
    asked: { feature: 'tasks', threadID: 'task-1' },
    taken: undefined,
  },
])('it runs $turn', async (row) => {
  const ctx = await setupTest();
  const taken = await ctx.readTaken(row.asked);

  expect(taken).toStrictEqual(row.taken);
});

test('it runs a new turn on the usual model once a thread may no longer run on the one set for it', async () => {
  const ctx = await setupTest();

  const asked = { feature: 'conversation', threadID: 'conversation-inbox/a' };

  const before = await ctx.readTaken(asked);

  ctx.withdrawModel();

  const after = await ctx.readTaken(asked);

  expect({ before, after }).toStrictEqual({
    before: { provider: 'shed', model: 'orchard-small', effort: '' },
    after: undefined,
  });
});

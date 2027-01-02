import { expect, test } from 'bun:test';
import type { PolicyInput } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeSiteDeniedRead } from './make-site-denied-read.ts';

// The read over an agent of its own in the allotment's inbox, one that stopped in the orchard's, and
// a call on the gate that came from the allotment. The rules allow each read and note who was judged.
async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const judged: { actor: string; thread: string | undefined }[] = [];

  const gardener = {
    kind: 'active' as const,
    agentID: 'gardener',
    actorID: 'gardener',
    subject: { type: 'agents.agent' as const, id: 'gardener' },
    grant: { type: 'agents.lifetime', id: 'spring' },
    model: null,
    memory: false,
    onlyUses: [],
    operations: [],
  };

  const stopped = { kind: 'stopped' } as const;

  const workers = new Map([['gardener', gardener]]);

  const participants = new Map(
    [
      ['allotment', 'gardener'],
      ['orchard', 'picker'],
    ].map(([inboxID = '', agentID = '']) => [
      inboxID,
      { membershipID: agentID, threadID: inboxID, inboxID, agentID, model: null },
    ]),
  );

  const calls = new Map([
    ['call-on-the-gate', { threadID: 'seed-talk', agentInboxID: 'allotment' }],
  ]);

  const isSiteDenied = makeSiteDeniedRead(
    (_wired, action: PolicyInput) => {
      judged.push({ actor: action.actor.id, thread: action.cause[0]?.id });

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
    { id: 'assistant', label: 'the assistant' },
    {
      readCallParent: (_wired, threadID) => {
        const parent = calls.get(threadID) ?? null;

        return Promise.resolve(parent);
      },
      registry: {
        readByActor: () => Promise.resolve({ kind: 'missing' }),
        resolveWorker: (_wired, agentID) => {
          const worker = workers.get(agentID) ?? stopped;

          return Promise.resolve(worker);
        },
      },
      ordinary: {
        readParticipation: (_wired, inboxID) => {
          const participant = participants.get(inboxID) ?? null;

          return Promise.resolve(participant);
        },
      },
    },
  );

  return {
    judged,
    read: (threadID: string) =>
      testHost.host.writePorts((wired) =>
        isSiteDenied(wired, { host: 'seeds.example', threadID, atMs: 0 }),
      ),
  };
}

test('it judges the site by the rules of the agent in the told thread', async () => {
  const ctx = await setupTest();
  const isDenied = await ctx.read('allotment');

  expect({ isDenied, judged: ctx.judged }).toStrictEqual({
    isDenied: false,
    judged: [{ actor: 'gardener', thread: 'allotment' }],
  });
});

test("it judges a call's own thread by the agent that the call came from", async () => {
  const ctx = await setupTest();

  await ctx.read('call-on-the-gate');

  expect(ctx.judged).toStrictEqual([{ actor: 'gardener', thread: 'call-on-the-gate' }]);
});

test('it judges a thread with no agent of its own as the assistant', async () => {
  const ctx = await setupTest();

  await ctx.read('shed');

  expect(ctx.judged).toStrictEqual([{ actor: 'assistant', thread: 'shed' }]);
});

test('it denies the site for a thread whose agent stopped, and asks no rule', async () => {
  const ctx = await setupTest();
  const isDenied = await ctx.read('orchard');

  expect({ isDenied, judged: ctx.judged }).toStrictEqual({ isDenied: true, judged: [] });
});

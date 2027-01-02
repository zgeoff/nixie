import { expect, test } from 'bun:test';
import type { Actor, PolicyInput } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { makeSiteDeniedRead } from './make-site-denied-read.ts';

// The read over an agent of its own in the allotment's inbox, one that stopped in the orchard's, and
// a call on the gate that came from the allotment. The rules allow each read and note who was judged.
async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const judged: { actor: Actor; cause: readonly string[] }[] = [];

  const gardener = {
    kind: 'active' as const,
    agentID: 'gardener',
    actorID: 'gardener',
    label: 'Gardener',
    subject: { type: 'agents.agent' as const, id: 'gardener' },
    grant: { type: 'agents.lifetime', id: 'spring' },
    model: null,
    memory: false,
    onlyUses: [],
    operations: [],
  };

  const stopped = { kind: 'stopped' } as const;

  const workers = new Map([['gardener', gardener]]);

  // A script's thread names itself first, then the thread that started it.
  const causes = new Map([
    ['unrecorded', []],
    [
      'call-on-the-gate',
      [
        { type: 'threads.thread' as const, id: 'call-on-the-gate' },
        { type: 'calls.call' as const, id: 'gate' },
        { type: 'agents.agent' as const, id: 'gardener' },
      ],
    ],
    [
      'misdirected',
      [
        { type: 'threads.thread' as const, id: 'misdirected' },
        { type: 'threads.thread' as const, id: 'allotment' },
        { type: 'conversation.membership' as const, id: 'another' },
      ],
    ],
    [
      'allotment',
      [
        { type: 'threads.thread' as const, id: 'allotment' },
        { type: 'conversation.membership' as const, id: 'gardener' },
      ],
    ],
    [
      'sowing',
      [
        { type: 'threads.thread' as const, id: 'sowing' },
        { type: 'scripts.script' as const, id: 'sowing' },
        { type: 'threads.thread' as const, id: 'allotment' },
      ],
    ],
  ]);

  const participants = new Map(
    [
      ['allotment', 'gardener'],
      ['unrecorded', 'gardener'],
      ['orchard', 'picker'],
    ].map(([inboxID = '', agentID = '']) => [
      inboxID,
      { membershipID: agentID, threadID: inboxID, inboxID, agentID, model: null },
    ]),
  );

  const calls = new Map([
    ['call-on-the-gate', { threadID: 'allotment', agentInboxID: 'allotment' }],
  ]);

  const isSiteDenied = makeSiteDeniedRead(
    (_wired, action: PolicyInput) => {
      const cause = action.cause.map((subject) => `${subject.type}:${subject.id}`);

      judged.push({ actor: action.actor, cause });

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
    {
      readCallParent: (_wired, threadID) => {
        const parent = calls.get(threadID) ?? null;

        return Promise.resolve(parent);
      },
      registry: {
        resolveWorker: (_wired, agentID) => {
          const worker = workers.get(agentID) ?? stopped;

          return Promise.resolve(worker);
        },
      },
      readCause: (_wired, threadID) => {
        const cause = causes.get(threadID) ?? [{ type: 'threads.thread' as const, id: threadID }];

        return Promise.resolve(cause);
      },
      readParticipation: (_wired, inboxID) => {
        const participant = participants.get(inboxID) ?? null;

        return Promise.resolve(participant);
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
    judged: [
      {
        actor: { id: 'gardener', label: 'Gardener' },
        cause: [
          'agents.agent:gardener',
          'threads.thread:allotment',
          'conversation.membership:gardener',
          'agents.lifetime:spring',
        ],
      },
    ],
  });
});

test("it judges a script's thread as the agent in the thread that started it", async () => {
  const ctx = await setupTest();

  await ctx.read('sowing');

  expect(ctx.judged).toStrictEqual([
    {
      actor: { id: 'gardener', label: 'Gardener' },
      cause: [
        'conversation.membership:gardener',
        'agents.agent:gardener',
        'threads.thread:sowing',
        'scripts.script:sowing',
        'threads.thread:allotment',
        'agents.lifetime:spring',
      ],
    },
  ]);
});

test("it judges a call's own thread by the agent that the call came from", async () => {
  const ctx = await setupTest();

  await ctx.read('call-on-the-gate');

  expect(ctx.judged).toStrictEqual([
    {
      actor: { id: 'gardener', label: 'Gardener' },
      cause: [
        'threads.thread:call-on-the-gate',
        'calls.call:gate',
        'agents.agent:gardener',
        'agents.lifetime:spring',
      ],
    },
  ]);
});

test.each(['shed', 'orchard', 'misdirected', 'unrecorded'])(
  'it denies a site read for %s without an active worker matching the assignment',
  async (threadID) => {
    const ctx = await setupTest();
    const isDenied = await ctx.read(threadID);

    expect({ isDenied, judged: ctx.judged }).toStrictEqual({ isDenied: true, judged: [] });
  },
);

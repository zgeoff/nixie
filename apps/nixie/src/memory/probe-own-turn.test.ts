import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { RecordedMessage } from '@heynixie/threads';
import { probeOwnTurn } from './probe-own-turn.ts';

type Speaker = 'user' | 'heard' | 'own' | 'otherThread' | 'feature';

type Said = readonly [seq: number, speaker: Speaker];

type OpenTurn = Readonly<{ turnID: string; startedAtMs: number; startedSeq: number }>;

// A thread whose record holds the messages, oldest first, with a turn that started at 1000.
async function setupTest(said: readonly Said[]) {
  const testHost = await startTestHost({ features: [] });

  const speakers: Readonly<Record<Speaker, RecordedMessage['from']>> = {
    user: { kind: 'user', actorID: 'owner', actionID: 'action-1' },
    heard: { kind: 'heard', feature: 'voice' },
    own: { kind: 'thread', threadID: 'thread-1' },
    otherThread: { kind: 'thread', threadID: 'thread-2' },
    feature: { kind: 'feature', name: 'reminders' },
  };

  const record = said.map(([seq, speaker]) => ({
    id: `message-${String(seq)}`,
    seq,
    from: speakers[speaker],
  }));

  return {
    turn: { turnID: 'turn-1', startedAtMs: 1, startedSeq: 1000 },
    asking: { cause: [{ type: 'threads.thread', id: 'thread-1' }], startedSeq: 1010 },
    probe: (turn: OpenTurn | null, action: Parameters<typeof probeOwnTurn>[2]) =>
      testHost.host.writePorts((wired) =>
        probeOwnTurn(
          {
            readRecord: (_wired, _threadID, query) => {
              const end =
                query.before === undefined
                  ? record.length
                  : record.findIndex((message) => message.id === query.before);

              return Promise.resolve(record.slice(Math.max(0, end - query.limit), end));
            },
            readToolUses: () => Promise.resolve({ turn, calls: [] }),
          },
          wired,
          action,
        ),
      ),
  };
}

test.each<{ title: string; said: readonly Said[]; expected: boolean }>([
  {
    title: "the user's messages alone",
    said: [
      [10, 'own'],
      [990, 'user'],
      [991, 'heard'],
    ],
    expected: true,
  },
  {
    title: "a feature's message beside the user's",
    said: [
      [10, 'own'],
      [990, 'feature'],
      [991, 'user'],
    ],
    expected: false,
  },
  {
    title: "another thread's message",
    said: [
      [10, 'own'],
      [990, 'user'],
      [991, 'otherThread'],
    ],
    expected: false,
  },
  {
    title: "the user's, before a feature's message came in while it ran",
    said: [
      [990, 'user'],
      [1005, 'feature'],
    ],
    expected: false,
  },
  {
    title: "the user's, before what the thread said in it",
    said: [
      [990, 'user'],
      [1005, 'own'],
    ],
    expected: true,
  },
  {
    title: "the user's, after a feature's message that the thread had answered",
    said: [
      [5, 'feature'],
      [10, 'own'],
      [990, 'user'],
    ],
    expected: true,
  },
  { title: 'no message', said: [[10, 'own']], expected: false },
  {
    title: "something that the record leaves out, before the user's message came in while it ran",
    said: [
      [10, 'own'],
      [1005, 'user'],
    ],
    expected: false,
  },
  {
    title: "a feature's message far back, past pages of the user's",
    said: [
      [5, 'feature'],
      ...Array.from({ length: 120 }, (_unused, index): Said => [index + 100, 'user']),
    ],
    expected: false,
  },
  {
    title: "pages of the user's messages alone",
    said: [
      [5, 'own'],
      ...Array.from({ length: 120 }, (_unused, index): Said => [index + 100, 'user']),
    ],
    expected: true,
  },
])('it judges a turn that began with $title', async (row) => {
  const ctx = await setupTest(row.said);
  const isOwn = await ctx.probe(ctx.turn, ctx.asking);

  expect(isOwn).toBe(row.expected);
});

test('it says no for an action that no open turn of a thread asked for', async () => {
  const ctx = await setupTest([[990, 'user']]);
  const withoutTurn = await ctx.probe(null, ctx.asking);
  const withoutThread = await ctx.probe(ctx.turn, { ...ctx.asking, cause: [] });

  expect([withoutTurn, withoutThread]).toStrictEqual([false, false]);
});

test('it says no for an action of a script, which can outlive the turn that began it', async () => {
  const ctx = await setupTest([[990, 'user']]);

  const isOwn = await ctx.probe(ctx.turn, {
    ...ctx.asking,
    cause: [{ type: 'threads.thread', id: 'script-1' }, ...ctx.asking.cause],
  });

  expect(isOwn).toBe(false);
});

test('it says no for an action that an earlier turn asked for and the user approved in this one', async () => {
  const ctx = await setupTest([[990, 'user']]);
  const isOwn = await ctx.probe(ctx.turn, { ...ctx.asking, startedSeq: 900 });

  expect(isOwn).toBe(false);
});

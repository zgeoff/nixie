import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import type { ThreadsTables } from '../types.ts';
import { THREADS_PROJECTION } from './threads-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<ThreadsTables>('threads', THREADS_MIGRATIONS),
    projection: THREADS_PROJECTION,
    readRows: (db) =>
      db
        .selectFrom('threads_threads as thread')
        .leftJoin('threads_messages as message', 'message.thread_id', 'thread.thread_id')
        .select([
          'thread.thread_id',
          'thread.is_stepping',
          'thread.is_turn_open',
          'message.message_id',
          'message.state',
        ])
        .orderBy('message.seq')
        .execute(),
  });

  return {
    ...projection,
    appendToThread: (kind: string, threadID: string, clear: object) =>
      projection.append(
        { kind, subject: { type: 'threads.thread', id: threadID }, clear: { ...clear } },
        1000,
      ),
    appendToMessage: (kind: string, messageID: string, clear: object) =>
      projection.append(
        { kind, subject: { type: 'threads.message', id: messageID }, clear: { ...clear } },
        2000,
      ),
  };
}

test.each([
  ['held for the step that acted', { isHeld: true }, [], 'unread' as const],
  [
    'dropped by the step that heard it another way',
    { isHeld: false },
    ['threads.dropped'],
    'dropped' as const,
  ],
])(
  'it leaves the thread at rest when a late result %s is forgotten after its step ended',
  async (_case, held, after, state) => {
    const ctx = await setupTest();

    await ctx.appendToThread('threads.opened', 'home', {
      feature: 'desk',
      kind: 'desk',
      cause: [],
      startedBy: null,
      withheld: [],
      inheritedUses: [],
    });

    await ctx.appendToMessage('threads.delivered', 'late-1', {
      threadID: 'home',
      type: 'threads.lateResult',
      sender: 'threads',
      keyDigest: 'digest-1',
      from: { kind: 'feature', id: 'threads', actionID: null },
      wakes: true,
      wakesAtMs: 0,
      wakesInRow: 0,
      actionID: 'action-1',
      isForUser: false,
      ...held,
    });

    for (const kind of after) {
      await ctx.appendToMessage(kind, 'late-1', {});
    }

    await ctx.appendToThread('threads.step-ended', 'home', {
      nextAtMs: null,
      heardInterrupt: false,
      isTurnOpen: false,
    });

    await ctx.erase({ subject: { type: 'threads.message', id: 'late-1' } });

    const rows = await ctx.readLiveAndRebuilt();

    expect(rows).toStrictEqual({
      live: [
        {
          thread_id: 'home',
          is_stepping: 0,
          is_turn_open: 0,
          message_id: 'late-1',
          state,
        },
      ],
      rebuilt: [
        {
          thread_id: 'home',
          is_stepping: 0,
          is_turn_open: 0,
          message_id: 'late-1',
          state,
        },
      ],
    });
  },
);

test.each([
  ['ended, with the message already due', 'ended' as const, 1000],
  ['open, with the message due later', 'open' as const, 3_600_000],
])(
  'it keeps a message unread when its thread finishes %s, live and rebuilt',
  async (_case, state, wakesAtMs) => {
    const ctx = await setupTest();

    await ctx.appendToThread('threads.opened', 'home', {
      feature: 'chores',
      kind: 'chores',
      cause: [],
      startedBy: null,
      withheld: [],
      inheritedUses: [],
    });

    await ctx.appendToMessage('threads.delivered', 'letter-1', {
      threadID: 'home',
      type: 'letters.arrived',
      sender: 'letters',
      keyDigest: 'digest-1',
      from: { kind: 'feature', id: 'letters', actionID: null },
      wakes: true,
      wakesAtMs,
      wakesInRow: 0,
      actionID: null,
      isHeld: false,
      isForUser: false,
    });

    await ctx.appendToThread('threads.finished', 'home', { state });

    const rows = await ctx.readLiveAndRebuilt();

    expect(rows).toStrictEqual({
      live: [
        {
          thread_id: 'home',
          is_stepping: 0,
          is_turn_open: 0,
          message_id: 'letter-1',
          state: 'unread',
        },
      ],
      rebuilt: [
        {
          thread_id: 'home',
          is_stepping: 0,
          is_turn_open: 0,
          message_id: 'letter-1',
          state: 'unread',
        },
      ],
    });
  },
);

test('it drops the news a window holds on a thread that ends, live and rebuilt after a forget', async () => {
  const ctx = await setupTest();

  await ctx.appendToThread('threads.opened', 'home', {
    feature: 'chores',
    kind: 'chores',
    cause: [],
    startedBy: null,
    withheld: [],
    inheritedUses: [],
  });

  await ctx.appendToMessage('threads.delivered', 'letter-1', {
    threadID: 'home',
    type: 'letters.arrived',
    sender: 'letters',
    keyDigest: 'digest-1',
    from: { kind: 'feature', id: 'letters', actionID: null },
    wakes: true,
    wakesAtMs: 3_600_000,
    wakesInRow: 0,
    actionID: null,
    isHeld: false,
    isForUser: false,
  });

  await ctx.appendToThread('threads.finished', 'home', { state: 'ended' });
  await ctx.erase({ subject: { type: 'threads.message', id: 'letter-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({
    live: [
      {
        thread_id: 'home',
        is_stepping: 0,
        is_turn_open: 0,
        message_id: 'letter-1',
        state: 'dropped',
      },
    ],
    rebuilt: [
      {
        thread_id: 'home',
        is_stepping: 0,
        is_turn_open: 0,
        message_id: 'letter-1',
        state: 'dropped',
      },
    ],
  });
});

test.each([
  ['open', 'a time of its open turn', { nextAtMs: 9000, isTurnOpen: true }, 1 as const],
  [
    'closed',
    'a time of its own, such as an idle wake',
    { nextAtMs: 9000, isTurnOpen: false },
    0 as const,
  ],
  ['closed', 'no time', { nextAtMs: null, isTurnOpen: false }, 0 as const],
])(
  'it leaves the turn %s when the step ends with %s, live and rebuilt',
  async (_state, _case, ended, isTurnOpen) => {
    const ctx = await setupTest();

    await ctx.appendToThread('threads.opened', 'home', {
      feature: 'desk',
      kind: 'desk',
      cause: [],
      startedBy: null,
      withheld: [],
      inheritedUses: [],
    });

    await ctx.appendToMessage('threads.delivered', 'note-1', {
      threadID: 'home',
      type: 'threads.text',
      sender: 'desk',
      keyDigest: 'digest-1',
      from: { kind: 'user', id: 'user', actionID: 'action-1' },
      wakes: true,
      wakesAtMs: 0,
      wakesInRow: 0,
      actionID: null,
      isHeld: false,
      isForUser: false,
    });

    await ctx.appendToThread('threads.taken', 'home', { messageIDs: ['note-1'] });
    await ctx.appendToThread('threads.step-ended', 'home', { heardInterrupt: false, ...ended });

    const rows = await ctx.readLiveAndRebuilt();

    expect({
      live: rows.live.map((row) => row.is_turn_open),
      rebuilt: rows.rebuilt.map((row) => row.is_turn_open),
    }).toStrictEqual({ live: [isTurnOpen], rebuilt: [isTurnOpen] });
  },
);

test('it keeps skipped placeholders out of the messages a step read, live and rebuilt', async () => {
  const ctx = await setupTest();

  await ctx.appendToThread('threads.opened', 'home', {
    feature: 'desk',
    kind: 'desk',
    cause: [],
    startedBy: null,
    withheld: [],
    inheritedUses: [],
  });

  for (const id of ['heard', 'missed']) {
    await ctx.appendToMessage('threads.delivered', id, {
      threadID: 'home',
      type: 'desk.text',
      sender: 'desk',
      keyDigest: id,
      from: { kind: 'feature', id: 'desk', actionID: null },
      wakes: true,
      wakesAtMs: 0,
      wakesInRow: 0,
      actionID: null,
      isHeld: false,
      isForUser: false,
    });
  }

  await ctx.erase({ subject: { type: 'threads.message', id: 'missed' } });

  await ctx.appendToThread('threads.taken', 'home', {
    messageIDs: ['heard', 'missed'],
    skipped: ['missed'],
  });

  await ctx.erase({ subject: { type: 'threads.message', id: 'heard' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(
    [rows.live, rows.rebuilt].map((messages) => messages.map((row) => row.state)),
  ).toStrictEqual([
    ['taken', 'shown'],
    ['taken', 'shown'],
  ]);
});

test('it keeps the open thread after forgetting and rebuilding', async () => {
  const ctx = await setupTest();

  await ctx.appendToThread('threads.opened', 'studio', {
    feature: 'desk',
    kind: 'desk',
    cause: [],
    startedBy: null,
    withheld: [],
    inheritedUses: [],
  });

  await ctx.erase({ subject: { type: 'threads.thread', id: 'studio' } });

  const kept = [
    { thread_id: 'studio', is_stepping: 0, is_turn_open: 0, message_id: null, state: null },
  ] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});

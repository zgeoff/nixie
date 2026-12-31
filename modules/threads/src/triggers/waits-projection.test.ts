import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import type { ThreadsTables } from '../types.ts';
import { WAITS_PROJECTION } from './waits-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<ThreadsTables>('threads', THREADS_MIGRATIONS),
    projection: WAITS_PROJECTION,
    readRows: (db) => db.selectFrom('threads_waits').selectAll().orderBy('wait_id').execute(),
  });

  return {
    ...projection,
    set: (waitID: string, untilMs: number) =>
      projection.append(
        {
          kind: 'threads.wait-set',
          subject: { type: 'threads.wait', id: waitID },
          clear: {
            owner: 'waiter',
            feature: 'chores',
            key: 'water',
            threadID: null,
            on: 'clock.daily',
            kind: 'chores',
            operations: null,
            ceiling: null,
            onlyUses: [],
            cause: [],
            sinceMs: 1_800_000_000_000,
            untilMs,
            windowMs: 0,
          },
          payload: { match: { at: '09:00' } },
        },
        1_800_000_000_000,
      ),
    hear: (waitID: string, refused: 'ended' | 'unknown' | 'no-file' | 'too-many-files') =>
      projection.append(
        {
          kind: 'threads.wait-heard',
          subject: { type: 'threads.wait', id: waitID },
          clear: { keyDigest: 'digest-1', threadID: 'chores/water', wakeAtMs: null, refused },
        },
        1_800_000_000_300,
      ),
    wake: (waitID: string, wakeAtMs: number) =>
      projection.append(
        {
          kind: 'threads.wait-heard',
          subject: { type: 'threads.wait', id: waitID },
          clear: { keyDigest: 'digest-1', threadID: 'chores/water', wakeAtMs, refused: null },
        },
        1_800_000_000_300,
      ),
    setForThread: (waitID: string) =>
      projection.append(
        {
          kind: 'threads.wait-set',
          subject: { type: 'threads.wait', id: waitID },
          clear: {
            owner: 'asker',
            feature: 'post',
            key: 'sent-1',
            threadID: 'chores/water',
            on: 'post.arrived',
            kind: 'chores',
            operations: null,
            ceiling: null,
            onlyUses: [{ type: 'post.box', in: ['red'] }],
            cause: [{ type: 'threads.thread', id: 'chores/water' }],
            sinceMs: 1_800_000_000_000,
            untilMs: null,
            windowMs: 0,
          },
          payload: { match: { sender: 'wren' } },
        },
        1_800_000_000_000,
      ),
    setUntil: (waitID: string, untilMs: number) =>
      projection.append(
        {
          kind: 'threads.wait-until-set',
          subject: { type: 'threads.wait', id: waitID },
          clear: { untilMs },
        },
        1_800_000_000_100,
      ),
    end: (waitID: string) =>
      projection.append(
        { kind: 'threads.wait-ended', subject: { type: 'threads.wait', id: waitID } },
        1_800_000_000_500,
      ),
  };
}

test('it keeps the replacing match forgotten live and after a rebuild, when only it is erased', async () => {
  const ctx = await setupTest();

  await ctx.set('wait-1', 1_800_000_001_000);

  const second = await ctx.set('wait-1', 1_800_000_002_000);

  await ctx.erase({ eventID: second.eventID });

  const forgotten = {
    wait_id: 'wait-1',
    event_id: second.eventID,
    owner: 'waiter' as const,
    feature: 'chores',
    key: 'water',
    thread_id: null,
    trigger_name: 'clock.daily',
    kind: 'chores',
    operations: null,
    ceiling_kind: null,
    ceiling_withheld: '[]',
    only_uses: '[]',
    cause: '[]',
    since_ms: 1_800_000_000_000,
    until_ms: 1_800_000_002_000,
    window_ms: 0,
    last_wake_at_ms: null,
    last_wake_set_at_ms: null,
    gone_since_ms: null,
    broken: null,
    is_forgotten: 1 as const,
    imported_brief_id: null,
    target_id: null,
    agent_id: null,
    set_by: null,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [forgotten], rebuilt: [forgotten] });
});

test('it keeps the replacing match live and after a rebuild, when only the replaced one is erased', async () => {
  const ctx = await setupTest();
  const first = await ctx.set('wait-1', 1_800_000_001_000);
  const second = await ctx.set('wait-1', 1_800_000_002_000);

  await ctx.erase({ eventID: first.eventID });

  const kept = {
    wait_id: 'wait-1',
    event_id: second.eventID,
    owner: 'waiter' as const,
    feature: 'chores',
    key: 'water',
    thread_id: null,
    trigger_name: 'clock.daily',
    kind: 'chores',
    operations: null,
    ceiling_kind: null,
    ceiling_withheld: '[]',
    only_uses: '[]',
    cause: '[]',
    since_ms: 1_800_000_000_000,
    until_ms: 1_800_000_002_000,
    window_ms: 0,
    last_wake_at_ms: null,
    last_wake_set_at_ms: null,
    gone_since_ms: null,
    broken: null,
    is_forgotten: 0 as const,
    imported_brief_id: null,
    target_id: null,
    agent_id: null,
    set_by: null,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [kept], rebuilt: [kept] });
});

test('it keeps an ended wait gone live and after a rebuild, when its set is erased after a new wait took its key', async () => {
  const ctx = await setupTest();
  const old = await ctx.set('wait-1', 1_800_000_001_000);

  await ctx.end('wait-1');

  const next = await ctx.set('wait-2', 1_800_000_002_000);

  await ctx.erase({ eventID: old.eventID });

  const current = {
    wait_id: 'wait-2',
    event_id: next.eventID,
    owner: 'waiter' as const,
    feature: 'chores',
    key: 'water',
    thread_id: null,
    trigger_name: 'clock.daily',
    kind: 'chores',
    operations: null,
    ceiling_kind: null,
    ceiling_withheld: '[]',
    only_uses: '[]',
    cause: '[]',
    since_ms: 1_800_000_000_000,
    until_ms: 1_800_000_002_000,
    window_ms: 0,
    last_wake_at_ms: null,
    last_wake_set_at_ms: null,
    gone_since_ms: null,
    broken: null,
    is_forgotten: 0 as const,
    imported_brief_id: null,
    target_id: null,
    agent_id: null,
    set_by: null,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [current], rebuilt: [current] });
});

test.each(['ended', 'unknown', 'no-file', 'too-many-files'] as const)(
  'it keeps a wait live and after a rebuild, when its thread refuses a firing as %s',
  async (refused) => {
    const ctx = await setupTest();
    const set = await ctx.set('wait-1', 1_800_000_001_000);

    await ctx.hear('wait-1', refused);

    const kept = {
      wait_id: 'wait-1',
      event_id: set.eventID,
      owner: 'waiter' as const,
      feature: 'chores',
      key: 'water',
      thread_id: null,
      trigger_name: 'clock.daily',
      kind: 'chores',
      operations: null,
      ceiling_kind: null,
      ceiling_withheld: '[]',
      only_uses: '[]',
      cause: '[]',
      since_ms: 1_800_000_000_000,
      until_ms: 1_800_000_001_000,
      window_ms: 0,
      last_wake_at_ms: null,
      last_wake_set_at_ms: null,
      gone_since_ms: null,
      broken: null,
      is_forgotten: 0 as const,
      imported_brief_id: null,
      target_id: null,
      agent_id: null,
      set_by: null,
    };

    const rows = await ctx.readLiveAndRebuilt();

    expect(rows).toStrictEqual({ live: [kept], rebuilt: [kept] });
  },
);

test('it keeps the time of a held wake and the time its news came, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.set('wait-1', 1_800_000_009_000);
  await ctx.wake('wait-1', 1_800_000_000_900);

  const rows = await ctx.readLiveAndRebuilt();

  const wakes = [...rows.live, ...rows.rebuilt].map((row) => [
    row.last_wake_at_ms,
    row.last_wake_set_at_ms,
  ]);

  expect(wakes).toStrictEqual([
    [1_800_000_000_900, 1_800_000_000_300],
    [1_800_000_000_900, 1_800_000_000_300],
  ]);
});

test('it keeps a wait of a thread with the end it got later, live and after a rebuild', async () => {
  const ctx = await setupTest();
  const set = await ctx.setForThread('wait-1');

  await ctx.setUntil('wait-1', 1_800_000_009_000);

  const kept = {
    wait_id: 'wait-1',
    event_id: set.eventID,
    owner: 'asker' as const,
    feature: 'post',
    key: 'sent-1',
    thread_id: 'chores/water',
    trigger_name: 'post.arrived',
    kind: 'chores',
    operations: null,
    ceiling_kind: null,
    ceiling_withheld: '[]',
    only_uses: '[{"type":"post.box","in":["red"]}]',
    cause: '[{"type":"threads.thread","id":"chores/water"}]',
    since_ms: 1_800_000_000_000,
    until_ms: 1_800_000_009_000,
    window_ms: 0,
    last_wake_at_ms: null,
    last_wake_set_at_ms: null,
    gone_since_ms: null,
    broken: null,
    is_forgotten: 0 as const,
    imported_brief_id: null,
    target_id: null,
    agent_id: null,
    set_by: null,
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [kept], rebuilt: [kept] });
});

test('it never brings an ended wait back when all its events are forgotten', async () => {
  const ctx = await setupTest();

  await ctx.setForThread('wait-1');
  await ctx.end('wait-1');
  await ctx.erase({ subject: { type: 'threads.wait', id: 'wait-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it retains a forgotten wait’s later deadline and wake when rebuilding', async () => {
  const ctx = await setupTest();

  await ctx.setForThread('wait-1');
  await ctx.setUntil('wait-1', 1_800_000_009_000);
  await ctx.wake('wait-1', 1_800_000_000_900);
  await ctx.erase({ subject: { type: 'threads.wait', id: 'wait-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows.live).toMatchObject([
    { is_forgotten: 1, until_ms: 1_800_000_009_000, last_wake_at_ms: 1_800_000_000_900 },
  ]);

  expect(rows.rebuilt).toStrictEqual(rows.live);
});

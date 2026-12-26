import { expect, test } from 'bun:test';
import type { NewEvent, SubjectRef } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { pickTimerCompletion } from '../delivery/pick-timer-completion.ts';
import { TIMERS_MIGRATIONS } from '../schema/timers-migrations.ts';
import type { TimersTables } from '../types.ts';
import { buildTimerReferences } from './build-timer-references.ts';
import { buildTimerSetDraft } from './build-timer-set-draft.ts';
import { timerProjection } from './timer-projection.ts';

type TimerDraftEvent = NewEvent & { readonly copies: readonly SubjectRef[] };

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<TimersTables>('timers', TIMERS_MIGRATIONS),
    projection: timerProjection,
    readRows: (db) => db.selectFrom('timers_timers').selectAll().execute(),
  });

  // Appends a draft of the timers' own as a feature's transaction does, its copies as references.
  const append = (event: TimerDraftEvent, atMs: number) => {
    const { copies, ...draft } = event;

    return store.append({ ...draft, references: buildTimerReferences(copies) }, atMs);
  };

  const projection = { ...store, append };

  const arm = async (dueAtMs: number) => {
    const set = await projection.append(
      buildTimerSetDraft({ key: 'garden/a1', topic: 'garden', dueAtMs, payload: {} }),
      1_800_000_000_000,
    );

    return set.eventID;
  };

  const end = async (
    setEventID: string,
    outcome: Parameters<typeof pickTimerCompletion>[0]['outcome'],
  ) => {
    const draft = pickTimerCompletion({
      delivered: { key: 'garden/a1', setEventID, attempts: 0, copies: [] },
      after: { setEventID, state: 'pending' },
      outcome,
      passed: null,
      nowMs: 1_800_000_001_000,
    });

    invariant(draft !== null, 'a pending timer always gets an end event');

    const ended = await projection.append(draft, 1_800_000_001_000);

    return ended.eventID;
  };

  const cancel = async (setEventID: string) => {
    const cancelled = await projection.append(
      {
        kind: 'timers.cancelled',
        subject: { type: 'timers.timer', id: 'garden/a1' },
        payload: { key: 'garden/a1', setEventID },
        copies: [],
      },
      1_800_000_000_500,
    );

    return cancelled.eventID;
  };

  return { ...projection, arm, end, cancel };
}

test('it builds the same pending timer live and after a rebuild', async () => {
  const ctx = await setupTest();
  const setEventID = await ctx.arm(1_800_000_001_000);

  const pending = {
    key: 'garden/a1',
    topic: 'garden',
    set_event_id: setEventID,
    set_seq: expect.any(Number),
    due_at_ms: 1_800_000_001_000,
    next_try_at_ms: 1_800_000_001_000,
    attempts: 0,
    state: 'pending' as const,
    copies: '[]',
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [pending], rebuilt: [pending] });
});

test('it keeps the subject a timer serves live and after a rebuild', async () => {
  const ctx = await setupTest();

  const set = await ctx.append(
    buildTimerSetDraft({
      key: 'garden/a1',
      topic: 'garden',
      dueAtMs: 1_800_000_001_000,
      payload: {},
      copies: [{ type: 'garden.bed', id: 'a1' }],
    }),
    1_800_000_000_000,
  );

  const serving = {
    key: 'garden/a1',
    topic: 'garden',
    set_event_id: set.eventID,
    set_seq: set.seq,
    due_at_ms: 1_800_000_001_000,
    next_try_at_ms: 1_800_000_001_000,
    attempts: 0,
    state: 'pending' as const,
    copies: JSON.stringify([{ type: 'garden.bed', id: 'a1' }]),
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [serving], rebuilt: [serving] });
});

test('it forgets a timer whose events are erased', async () => {
  const ctx = await setupTest();

  await ctx.arm(1_800_000_001_000);
  await ctx.erase({ subject: { type: 'timers.timer', id: 'garden/a1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it keeps a cancelled timer gone after a rebuild when the cancellation is erased', async () => {
  const ctx = await setupTest();
  const setEventID = await ctx.arm(1_800_000_001_000);
  const cancelledID = await ctx.cancel(setEventID);

  await ctx.erase({ eventID: cancelledID });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it never leaves a timer pending after a rebuild when its fired event is erased', async () => {
  const ctx = await setupTest();
  const setEventID = await ctx.arm(1_800_000_001_000);
  const firedID = await ctx.end(setEventID, { kind: 'returned', value: { kind: 'done' } });

  await ctx.erase({ eventID: firedID });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it never re-arms a key that already fired', async () => {
  const ctx = await setupTest();
  const setEventID = await ctx.arm(1_800_000_001_000);

  await ctx.end(setEventID, { kind: 'returned', value: { kind: 'done' } });
  await ctx.arm(1_800_000_009_000);

  const fired = {
    key: 'garden/a1',
    topic: 'garden',
    set_event_id: setEventID,
    set_seq: expect.any(Number),
    due_at_ms: 1_800_000_001_000,
    next_try_at_ms: 1_800_000_001_000,
    attempts: 1,
    state: 'fired' as const,
    copies: '[]',
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [fired], rebuilt: [fired] });
});

test('it keeps a replaced timer gone after a rebuild when the replacement is erased', async () => {
  const ctx = await setupTest();

  await ctx.arm(1_800_000_001_000);

  const replacementID = await ctx.arm(1_800_000_002_000);

  await ctx.erase({ eventID: replacementID });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it keeps the replacement after a rebuild when the replaced set is erased', async () => {
  const ctx = await setupTest();
  const replacedID = await ctx.arm(1_800_000_009_000);
  const replacementID = await ctx.arm(1_800_000_001_000);

  await ctx.erase({ eventID: replacedID });

  const pending = {
    key: 'garden/a1',
    topic: 'garden',
    set_event_id: replacementID,
    set_seq: expect.any(Number),
    due_at_ms: 1_800_000_001_000,
    next_try_at_ms: 1_800_000_001_000,
    attempts: 0,
    state: 'pending' as const,
    copies: '[]',
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [pending], rebuilt: [pending] });
});

test('it drops a deferred timer both live and after a rebuild when the deferral is erased', async () => {
  const ctx = await setupTest();
  const setEventID = await ctx.arm(1_800_000_001_000);

  const deferredID = await ctx.end(setEventID, {
    kind: 'returned',
    value: { kind: 'retry', reason: 'the shed is locked' },
  });

  await ctx.erase({ eventID: deferredID });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it backs off a deferred timer, keeping its due time', async () => {
  const ctx = await setupTest();
  const setEventID = await ctx.arm(1_800_000_001_000);

  await ctx.end(setEventID, { kind: 'threw', error: 'the shed is locked' });

  const backingOff = {
    key: 'garden/a1',
    topic: 'garden',
    set_event_id: setEventID,
    set_seq: expect.any(Number),
    due_at_ms: 1_800_000_001_000,
    next_try_at_ms: 1_800_000_061_000,
    attempts: 1,
    state: 'pending' as const,
    copies: '[]',
  };

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({
    live: [backingOff],
    rebuilt: [backingOff],
  });
});

test('it drops a deferred timer live and after a rebuild when the subject it serves is erased', async () => {
  const ctx = await setupTest();

  const set = await ctx.append(
    buildTimerSetDraft({
      key: 'garden/a1',
      topic: 'garden',
      dueAtMs: 1_800_000_001_000,
      payload: {},
      copies: [{ type: 'garden.bed', id: 'a1' }],
    }),
    1_800_000_000_000,
  );

  const draft = pickTimerCompletion({
    delivered: {
      key: 'garden/a1',
      setEventID: set.eventID,
      attempts: 0,
      copies: [{ type: 'garden.bed', id: 'a1' }],
    },
    after: { setEventID: set.eventID, state: 'pending' },
    outcome: { kind: 'returned', value: { kind: 'retry', reason: 'the shed is locked' } },
    passed: null,
    nowMs: 1_800_000_001_000,
  });

  invariant(draft !== null, 'a pending timer always gets an end event');

  await ctx.append(draft, 1_800_000_001_000);
  await ctx.erase({ subject: { type: 'garden.bed', id: 'a1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it keeps a timer that serves another subject when one served subject is erased', async () => {
  const ctx = await setupTest();

  await ctx.append(
    buildTimerSetDraft({
      key: 'garden/a1',
      topic: 'garden',
      dueAtMs: 1_800_000_001_000,
      payload: {},
      copies: [{ type: 'garden.bed', id: 'a1' }],
    }),
    1_800_000_000_000,
  );

  const kept = await ctx.append(
    buildTimerSetDraft({
      key: 'garden/b2',
      topic: 'garden',
      dueAtMs: 1_800_000_001_000,
      payload: {},
      copies: [{ type: 'garden.bed', id: 'b2' }],
    }),
    1_800_000_000_000,
  );

  await ctx.erase({ subject: { type: 'garden.bed', id: 'a1' } });

  const rows = await ctx.readLiveAndRebuilt();

  const keys = {
    live: rows.live.map((row) => [row.key, row.set_event_id]),
    rebuilt: rows.rebuilt.map((row) => [row.key, row.set_event_id]),
  };

  expect(keys).toStrictEqual({
    live: [['garden/b2', kept.eventID]],
    rebuilt: [['garden/b2', kept.eventID]],
  });
});

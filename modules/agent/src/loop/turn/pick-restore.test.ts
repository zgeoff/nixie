import { expect, test } from 'bun:test';
import { pickRestore } from './pick-restore.ts';

function setupTest() {
  const everything = { type: 'kernel.everything', id: 'everything' };

  return {
    // A restore at 100 that the user resumed at 200.
    lifted: {
      subject: everything,
      scope: 'all',
      sinceMs: 100,
      untilMs: 200,
      restored: { copyID: 'copy-1', takenAtMs: 50 },
    },

    // A restore at 300 that still holds nixie.
    held: {
      subject: everything,
      reason: { kind: 'restored', copyID: 'copy-2', takenAtMs: 250 },
      sinceMs: 300,
    },

    // One whose host had a clock behind the time that the copy was taken.
    behind: {
      subject: everything,
      reason: { kind: 'restored', copyID: 'copy-3', takenAtMs: 600 },
      sinceMs: 500,
    },
    paused: { subject: everything, reason: { kind: 'paused' }, sinceMs: 400 },
  } as const;
}

test.each([
  {
    title: 'the restore that still holds nixie over one that the user resumed',
    holds: ['paused', 'held'],
    pastHolds: ['lifted'],
    openedAtMs: 10,
    expected: { copyID: 'copy-2', takenAtMs: 250, atMs: 300 },
  },
  {
    title: 'a restore that the user has resumed',
    holds: [],
    pastHolds: ['lifted'],
    openedAtMs: 10,
    expected: { copyID: 'copy-1', takenAtMs: 50, atMs: 100 },
  },
  {
    title: 'a restore on a host whose clock is behind the copy',
    holds: ['behind'],
    pastHolds: [],
    openedAtMs: 550,
    expected: { copyID: 'copy-3', takenAtMs: 600, atMs: 500 },
  },
  {
    title: 'none for a pause',
    holds: ['paused'],
    pastHolds: [],
    openedAtMs: 10,
    expected: null,
  },
  {
    title: 'none for a thread that opened after the restore',
    holds: ['held'],
    pastHolds: [],
    openedAtMs: 350,
    expected: null,
  },
] as const)('it picks $title', (row) => {
  const ctx = setupTest();

  const restore = pickRestore({
    holds: row.holds.map((name) => ctx[name]),
    pastHolds: row.pastHolds.map((name) => ctx[name]),
    openedAtMs: row.openedAtMs,
  });

  expect(restore).toStrictEqual(row.expected);
});

import { expect, test } from 'bun:test';
import { pickIssueChanges } from './pick-issue-changes.ts';

function setupTest() {
  const dry = { key: 'pump', text: 'The pump is dry.', needsUser: false } as const;

  return {
    dry,
    open: {
      ...dry,
      issueID: 'hli-1',
      part: 'water',
      threadID: null,
      openedAtMs: 0,
      rewordedAtMs: null,
    },
    nothing: { opens: [], changes: [], closes: [], pending: new Map<string, number>() },
  };
}

test.each([
  {
    title: 'opens at once what only you can fix',
    reported: { needsUser: true },
    canClose: true,
    waitedMs: null,
    opens: true,
    waitsFromMs: null,
  },
  {
    title: 'holds back what a later try may mend',
    reported: {},
    canClose: true,
    waitedMs: null,
    opens: false,
    waitsFromMs: 1_000_000,
  },
  {
    title: 'still holds it back just short of 10 minutes',
    reported: {},
    canClose: true,
    waitedMs: 599_999,
    opens: false,
    waitsFromMs: 400_001,
  },
  {
    title: 'opens it once it has been reported for 10 minutes',
    reported: {},
    canClose: true,
    waitedMs: 600_000,
    opens: true,
    waitsFromMs: null,
  },
  {
    title: "opens before the check's first look has ended what only you can fix",
    reported: { needsUser: true },
    canClose: false,
    waitedMs: null,
    opens: true,
    waitsFromMs: null,
  },
])('it $title', (row) => {
  const ctx = setupTest();
  const issue = { ...ctx.dry, ...row.reported };

  const waiting: [string, number][] =
    row.waitedMs === null ? [] : [['pump', 1_000_000 - row.waitedMs]];

  const picked = pickIssueChanges({
    part: 'water',
    open: [],
    outcome: { kind: 'reported', issues: [issue], canClose: row.canClose },
    pending: new Map(waiting),
    nowMs: 1_000_000,
  });

  const left: [string, number][] = row.waitsFromMs === null ? [] : [['pump', row.waitsFromMs]];
  const opens = row.opens ? [{ ...issue, part: 'water' }] : [];

  expect(picked).toStrictEqual({ ...ctx.nothing, opens, pending: new Map(left) });
});

test('it forgets a wait that the check no longer reports', () => {
  const ctx = setupTest();

  const picked = pickIssueChanges({
    part: 'water',
    open: [],
    outcome: { kind: 'reported', issues: [], canClose: true },
    pending: new Map([['pump', 0]]),
    nowMs: 1_000_000,
  });

  expect(picked).toStrictEqual(ctx.nothing);
});

test('it forgets a wait that the check leaves out before its first look has ended', () => {
  const ctx = setupTest();

  const picked = pickIssueChanges({
    part: 'water',
    open: [],
    outcome: { kind: 'reported', issues: [], canClose: false },
    pending: new Map([['pump', 0]]),
    nowMs: 1_000_000,
  });

  expect(picked).toStrictEqual(ctx.nothing);
});

test('it closes what the check no longer reports', () => {
  const ctx = setupTest();

  const picked = pickIssueChanges({
    part: 'water',
    open: [ctx.open],
    outcome: { kind: 'reported', issues: [], canClose: true },
    pending: new Map(),
    nowMs: 1_000_000,
  });

  expect(picked).toStrictEqual({ ...ctx.nothing, closes: [ctx.open] });
});

test("it closes nothing before the check's first look has ended", () => {
  const ctx = setupTest();

  const picked = pickIssueChanges({
    part: 'water',
    open: [ctx.open],
    outcome: { kind: 'reported', issues: [], canClose: false },
    pending: new Map(),
    nowMs: 1_000_000,
  });

  expect(picked).toStrictEqual(ctx.nothing);
});

test('it keeps one issue when only its text changes', () => {
  const ctx = setupTest();
  const issue = { ...ctx.dry, text: 'The pump is off.' };

  const picked = pickIssueChanges({
    part: 'water',
    open: [ctx.open],
    outcome: { kind: 'reported', issues: [issue], canClose: true },
    pending: new Map(),
    nowMs: 1_000_000,
  });

  expect(picked).toStrictEqual({ ...ctx.nothing, changes: [{ issueID: 'hli-1', issue }] });
});

test('it closes nothing when the check fails, and counts the failure toward an issue of the part', () => {
  const ctx = setupTest();

  const picked = pickIssueChanges({
    part: 'water',
    open: [ctx.open],
    outcome: { kind: 'failed' },
    pending: new Map(),
    nowMs: 1_000_000,
  });

  expect(picked).toStrictEqual({ ...ctx.nothing, pending: new Map([['check', 1_000_000]]) });
});

test('it opens an issue of the part once its check has failed for 10 minutes', () => {
  const picked = pickIssueChanges({
    part: 'water',
    open: [],
    outcome: { kind: 'failed' },
    pending: new Map([['check', 400_000]]),
    nowMs: 1_000_000,
  });

  expect(picked.opens).toStrictEqual([
    {
      key: 'check',
      text: 'nixie keeps failing to check the part water.',
      needsUser: false,
      part: 'water',
    },
  ]);
});

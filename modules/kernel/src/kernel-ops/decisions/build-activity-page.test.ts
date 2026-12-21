import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ActionID } from '../../types.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildActivityPage } from './build-activity-page.ts';

test('it returns a full page oldest first with the next cursor and more to read', () => {
  const rows = [
    { settledSeq: 4, record: buildMockActionRecord({ id: toTagged<ActionID>('a-1') }) },
    { settledSeq: 7, record: buildMockActionRecord({ id: toTagged<ActionID>('a-2') }) },
    { settledSeq: 9, record: buildMockActionRecord({ id: toTagged<ActionID>('a-3') }) },
  ];

  expect(
    buildActivityPage(rows, { order: 'oldest-first', afterSeq: 0, limit: 2 }, null),
  ).toStrictEqual({
    records: [
      buildMockActionRecord({ id: toTagged<ActionID>('a-1') }),
      buildMockActionRecord({ id: toTagged<ActionID>('a-2') }),
    ],
    nextAfterSeq: 7,
    nextBeforeSeq: 4,
    hasMore: true,
    isStoppedEarly: false,
  });
});

test('it returns the last page oldest first with nothing more to read', () => {
  const rows = [
    { settledSeq: 9, record: buildMockActionRecord({ id: toTagged<ActionID>('a-3') }) },
  ];

  expect(
    buildActivityPage(rows, { order: 'oldest-first', afterSeq: 7, limit: 2 }, null),
  ).toStrictEqual({
    records: [buildMockActionRecord({ id: toTagged<ActionID>('a-3') })],
    nextAfterSeq: 9,
    nextBeforeSeq: 9,
    hasMore: false,
    isStoppedEarly: false,
  });
});

test("it keeps the caller's cursor when nothing new has settled", () => {
  expect(
    buildActivityPage([], { order: 'oldest-first', afterSeq: 9, limit: 2 }, null),
  ).toStrictEqual({
    records: [],
    nextAfterSeq: 9,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });
});

test('it returns a full page newest first, with the newest seq to follow from and the oldest to page back from', () => {
  const rows = [
    { settledSeq: 9, record: buildMockActionRecord({ id: toTagged<ActionID>('a-3') }) },
    { settledSeq: 7, record: buildMockActionRecord({ id: toTagged<ActionID>('a-2') }) },
    { settledSeq: 4, record: buildMockActionRecord({ id: toTagged<ActionID>('a-1') }) },
  ];

  expect(
    buildActivityPage(rows, { order: 'newest-first', beforeSeq: null, limit: 2 }, null),
  ).toStrictEqual({
    records: [
      buildMockActionRecord({ id: toTagged<ActionID>('a-3') }),
      buildMockActionRecord({ id: toTagged<ActionID>('a-2') }),
    ],
    nextAfterSeq: 9,
    nextBeforeSeq: 7,
    hasMore: true,
    isStoppedEarly: false,
  });
});

test("it keeps the caller's cursor when nothing older is left", () => {
  expect(
    buildActivityPage([], { order: 'newest-first', beforeSeq: 4, limit: 2 }, null),
  ).toStrictEqual({
    records: [],
    nextAfterSeq: 0,
    nextBeforeSeq: 4,
    hasMore: false,
    isStoppedEarly: false,
  });
});

test('it points the cursor oldest first at the last action a stopped query read, past its one match', () => {
  const rows = [
    { settledSeq: 4, record: buildMockActionRecord({ id: toTagged<ActionID>('a-1') }) },
  ];

  expect(
    buildActivityPage(rows, { order: 'oldest-first', afterSeq: 0, limit: 2 }, 30),
  ).toStrictEqual({
    records: [buildMockActionRecord({ id: toTagged<ActionID>('a-1') })],
    nextAfterSeq: 30,
    nextBeforeSeq: 4,
    hasMore: true,
    isStoppedEarly: true,
  });
});

test('it points the cursor newest first at the last action a stopped query read, with no match', () => {
  expect(
    buildActivityPage([], { order: 'newest-first', beforeSeq: 90, limit: 2 }, 60),
  ).toStrictEqual({
    records: [],
    nextAfterSeq: 0,
    nextBeforeSeq: 60,
    hasMore: true,
    isStoppedEarly: true,
  });
});

test('it says a query that filled its page as it stopped did not stop early, and pages from its last match', () => {
  const rows = [
    { settledSeq: 4, record: buildMockActionRecord({ id: toTagged<ActionID>('a-1') }) },
    { settledSeq: 7, record: buildMockActionRecord({ id: toTagged<ActionID>('a-2') }) },
  ];

  expect(
    buildActivityPage(rows, { order: 'oldest-first', afterSeq: 0, limit: 2 }, 30),
  ).toStrictEqual({
    records: [
      buildMockActionRecord({ id: toTagged<ActionID>('a-1') }),
      buildMockActionRecord({ id: toTagged<ActionID>('a-2') }),
    ],
    nextAfterSeq: 7,
    nextBeforeSeq: 4,
    hasMore: true,
    isStoppedEarly: false,
  });
});

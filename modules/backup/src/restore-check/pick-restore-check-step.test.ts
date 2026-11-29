import { expect, test } from 'bun:test';
import { pickRestoreCheckStep } from './pick-restore-check-step';

// every row is read at 1_000_000_000_000 ms
test.each([
  {
    title: 'the first check, once a set is published',
    latest: null,
    hasPublishedSet: true,
    outcome: { status: 'none' },
    expected: { step: 'request' },
  },
  {
    title: 'no check while no set is published',
    latest: null,
    hasPublishedSet: false,
    outcome: { status: 'none' },
    expected: { step: 'wait' },
  },
  {
    title: 'a passed check 29 days old',
    latest: { requestedAt: 997_494_400_000, state: 'passed', finishedAt: 997_494_400_000 },
    hasPublishedSet: true,
    outcome: { status: 'none' },
    expected: { step: 'wait' },
  },
  {
    title: 'a passed check 30 days old',
    latest: { requestedAt: 997_408_000_000, state: 'passed', finishedAt: 997_408_000_000 },
    hasPublishedSet: true,
    outcome: { status: 'none' },
    expected: { step: 'request' },
  },
  {
    title: 'a failed check an hour old',
    latest: { requestedAt: 999_996_400_000, state: 'failed', finishedAt: 999_996_400_000 },
    hasPublishedSet: true,
    outcome: { status: 'none' },
    expected: { step: 'wait' },
  },
  {
    title: 'a failed check a day old',
    latest: { requestedAt: 999_913_600_000, state: 'failed', finishedAt: 999_913_600_000 },
    hasPublishedSet: true,
    outcome: { status: 'none' },
    expected: { step: 'request' },
  },
  {
    title: 'a request the job answered with copies',
    latest: { requestedAt: 999_999_940_000, state: 'requested', finishedAt: null },
    hasPublishedSet: true,
    outcome: { status: 'fetched' },
    expected: { step: 'check-copies' },
  },
  {
    title: 'a request the job answered with a failed fetch',
    latest: { requestedAt: 999_999_940_000, state: 'requested', finishedAt: null },
    hasPublishedSet: true,
    outcome: { status: 'failed', step: 'list' },
    expected: {
      step: 'fail',
      detail: 'the backup job could not fetch the newest copies, at step list',
    },
  },
  {
    title: 'a request with no answer yet',
    latest: { requestedAt: 999_999_940_000, state: 'requested', finishedAt: null },
    hasPublishedSet: true,
    outcome: { status: 'none' },
    expected: { step: 'wait' },
  },
  {
    title: 'a request with no answer after a day',
    latest: { requestedAt: 999_913_599_999, state: 'requested', finishedAt: null },
    hasPublishedSet: true,
    outcome: { status: 'none' },
    expected: { step: 'fail', detail: 'the backup job did not answer the request within a day' },
  },
] as const)('#pickRestoreCheckStep picks the step for $title', (row) => {
  const step = pickRestoreCheckStep({
    latest: row.latest,
    hasPublishedSet: row.hasPublishedSet,
    outcome: row.outcome,
    nowMs: 1_000_000_000_000,
  });

  expect(step).toStrictEqual(row.expected);
});

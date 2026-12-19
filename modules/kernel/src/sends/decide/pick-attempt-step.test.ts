import { expect, test } from 'bun:test';
import { pickAttemptStep } from './pick-attempt-step.ts';

test('it maps a reply to done', () => {
  expect(
    pickAttemptStep(
      { kind: 'sent', sent: { receipt: 'r-1' } },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({
    kind: 'done',
    sent: { receipt: 'r-1' },
  });
});

test('it maps a refusal with no effect to failed', () => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'mailbox full', canClear: false, retryAfterMs: null },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'failed', reason: 'mailbox full' });
});

test.each([
  { attempt: 1, atMs: 31_000 },
  { attempt: 2, atMs: 121_000 },
  { attempt: 3, atMs: 481_000 },
  { attempt: 4, atMs: 1_801_000 },
])('it retries a refusal that can clear on attempt $attempt at $atMs', (row) => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: null },
      {
        attempt: row.attempt,
        earlierRefusals: row.attempt - 1,
        hasOnlyEarlierRefusals: true,
        nowMs: 1000,
      },
    ),
  ).toStrictEqual({ kind: 'retry', atMs: row.atMs });
});

test.each([
  { attempt: 5, earlierRefusals: 4, refusals: 5 },
  { attempt: 6, earlierRefusals: 5, refusals: 6 },
  { attempt: 5, earlierRefusals: 3, refusals: 4 },
])(
  'it asks the owner with the last reason and $refusals refusals when every try was turned down by attempt $attempt',
  (row) => {
    expect(
      pickAttemptStep(
        { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: null },
        {
          attempt: row.attempt,
          earlierRefusals: row.earlierRefusals,
          hasOnlyEarlierRefusals: true,
          nowMs: 1000,
        },
      ),
    ).toStrictEqual({ kind: 'ask-refused', refusals: row.refusals, refusal: 'busy' });
  },
);

test('it asks whether the send went out, when an earlier attempt may have gone out before the last refusal', () => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: null },
      { attempt: 5, earlierRefusals: 3, hasOnlyEarlierRefusals: false, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'ask-unknown', reason: 'retries-exhausted' });
});

test('it fails a refusal with no effect on the fifth attempt too', () => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'mailbox full', canClear: false, retryAfterMs: null },
      { attempt: 5, earlierRefusals: 4, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'failed', reason: 'mailbox full' });
});

test('it waits longer when the service names a later retry time', () => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: 90_000 },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 91_000 });
});

test('it keeps the schedule when the service names an earlier retry time', () => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: 5000 },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 31_000 });
});

test.each([
  { hint: 'NaN', retryAfterMs: Number.NaN },
  { hint: 'Infinity', retryAfterMs: Number.POSITIVE_INFINITY },
  { hint: '-Infinity', retryAfterMs: Number.NEGATIVE_INFINITY },
])('it keeps the schedule when the service names a retry time of $hint', (row) => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: row.retryAfterMs },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 31_000 });
});

test('it keeps the schedule when the service names a retry time too large to store', () => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: Number.MAX_VALUE },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 31_000 });
});

test('it rounds a retry time in part milliseconds up to the next whole one', () => {
  expect(
    pickAttemptStep(
      { kind: 'refused', reason: 'busy', canClear: true, retryAfterMs: 90_000.25 },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 91_001 });
});

test('it maps a throw, a dropped connection or an abort to unknown', () => {
  expect(
    pickAttemptStep(
      { kind: 'unknown', reason: 'socket hang up' },
      { attempt: 1, earlierRefusals: 0, hasOnlyEarlierRefusals: true, nowMs: 1000 },
    ),
  ).toStrictEqual({
    kind: 'unknown',
    reason: 'socket hang up',
  });
});

import { expect, test } from 'bun:test';
import type { AttemptFacts } from './pick-attempt-step.ts';
import { pickAttemptStep } from './pick-attempt-step.ts';

function setupTest() {
  const first: AttemptFacts = {
    attempts: 1,
    tries: 5,
    hasProbe: true,
    mayHaveGone: false,
    nowMs: 1000,
  };

  return { first };
}

test('it maps a reply to done', () => {
  const ctx = setupTest();

  expect(pickAttemptStep({ kind: 'sent', sent: { receipt: 'r-1' } }, ctx.first)).toStrictEqual({
    kind: 'done',
    sent: { receipt: 'r-1' },
  });
});

test('it maps a refusal with no effect to failed', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'mailbox full',
        canClear: false,
        retryAfterMs: null,
        mayHaveChanged: false,
      },
      ctx.first,
    ),
  ).toStrictEqual({ kind: 'failed', reason: 'mailbox full', mayHaveGone: false });
});

test.each([
  { attempt: 1, atMs: 31_000 },
  { attempt: 2, atMs: 121_000 },
  { attempt: 3, atMs: 481_000 },
  { attempt: 4, atMs: 1_801_000 },
])('it retries a refusal that can clear on attempt $attempt at $atMs', (row) => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: null,
        mayHaveChanged: false,
      },
      { ...ctx.first, attempts: row.attempt },
    ),
  ).toStrictEqual({ kind: 'retry', atMs: row.atMs });
});

test.each([{ attempt: 5 }, { attempt: 6 }])(
  'it fails a send with the last reason when every try was turned down by attempt $attempt',
  (row) => {
    const ctx = setupTest();

    expect(
      pickAttemptStep(
        {
          kind: 'refused',
          reason: 'busy',
          canClear: true,
          retryAfterMs: null,
          mayHaveChanged: false,
        },
        { ...ctx.first, attempts: row.attempt },
      ),
    ).toStrictEqual({
      kind: 'failed',
      reason: 'it kept failing and ran out of retries: busy',
      mayHaveGone: false,
    });
  },
);

test('it asks whether the send went out, when an earlier attempt may have gone out before the last refusal', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: null,
        mayHaveChanged: false,
      },
      { ...ctx.first, attempts: 5, mayHaveGone: true },
    ),
  ).toStrictEqual({
    kind: 'give-up',
    reason: 'retries-exhausted',
    words: 'it kept failing and ran out of retries: busy',
  });
});

test('it fails a refusal with no effect on the fifth attempt too', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'mailbox full',
        canClear: false,
        retryAfterMs: null,
        mayHaveChanged: false,
      },
      { ...ctx.first, attempts: 5 },
    ),
  ).toStrictEqual({ kind: 'failed', reason: 'mailbox full', mayHaveGone: false });
});

test('it waits longer when the service names a later retry time', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: 90_000,
        mayHaveChanged: false,
      },
      ctx.first,
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 91_000 });
});

test('it keeps the schedule when the service names an earlier retry time', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: 5000,
        mayHaveChanged: false,
      },
      ctx.first,
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 31_000 });
});

test.each([
  { hint: 'NaN', retryAfterMs: Number.NaN, mayHaveChanged: false },
  { hint: 'Infinity', retryAfterMs: Number.POSITIVE_INFINITY, mayHaveChanged: false },
  { hint: '-Infinity', retryAfterMs: Number.NEGATIVE_INFINITY, mayHaveChanged: false },
])('it keeps the schedule when the service names a retry time of $hint', (row) => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: row.retryAfterMs,
        mayHaveChanged: false,
      },
      ctx.first,
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 31_000 });
});

test('it keeps the schedule when the service names a retry time too large to store', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: Number.MAX_VALUE,
        mayHaveChanged: false,
      },
      ctx.first,
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 31_000 });
});

test('it rounds a retry time in part milliseconds up to the next whole one', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: 90_000.25,
        mayHaveChanged: false,
      },
      ctx.first,
    ),
  ).toStrictEqual({ kind: 'retry', atMs: 91_001 });
});

test('it maps a throw, a dropped connection or an abort to unknown', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep({ kind: 'unknown', thrown: { error: new Error('socket hang up') } }, ctx.first),
  ).toStrictEqual({
    kind: 'unknown',
  });
});

test('it never reads a plain refusal after a lost attempt as not sent', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'mailbox full',
        canClear: false,
        retryAfterMs: null,
        mayHaveChanged: false,
      },
      { ...ctx.first, attempts: 2, mayHaveGone: true },
    ),
  ).toStrictEqual({ kind: 'give-up', reason: 'refused', words: 'mailbox full' });
});

test('it ends a refusal that may have changed something at once, though it says it can clear', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'the hose came off',
        canClear: true,
        retryAfterMs: null,
        mayHaveChanged: true,
      },
      ctx.first,
    ),
  ).toStrictEqual({ kind: 'failed', reason: 'the hose came off', mayHaveGone: true });
});

test('it looks at work that goes on when the service said, and no sooner than a second from now', () => {
  const ctx = setupTest();

  expect(pickAttemptStep({ kind: 'working', lookAtMs: 1200 }, ctx.first)).toStrictEqual({
    kind: 'working',
    lookAtMs: 2000,
  });
});

test('it counts work that goes on as unknown for a send with no probe', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep({ kind: 'working', lookAtMs: 9000 }, { ...ctx.first, hasProbe: false }),
  ).toStrictEqual({ kind: 'unknown' });
});

test('it fails a refusal that can clear once the tries that the send gives run out', () => {
  const ctx = setupTest();

  expect(
    pickAttemptStep(
      {
        kind: 'refused',
        reason: 'busy',
        canClear: true,
        retryAfterMs: null,
        mayHaveChanged: false,
      },
      { ...ctx.first, attempts: 3, tries: 3 },
    ),
  ).toStrictEqual({
    kind: 'failed',
    reason: 'it kept failing and ran out of retries: busy',
    mayHaveGone: false,
  });
});

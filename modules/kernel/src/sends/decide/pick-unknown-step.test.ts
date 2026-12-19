import { expect, test } from 'bun:test';
import { pickUnknownStep } from './pick-unknown-step.ts';

test('it brings an unknown outcome of a send that never retries to the owner', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'never' },
      hasProbe: false,
      streak: 1,
      attempts: 1,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      settlesWithinMs: 60_000,
      nowMs: 5000,
    }),
  ).toStrictEqual({ kind: 'ask', reason: 'no-retry' });
});

test.each([
  { attempts: 1, atMs: 35_000 },
  { attempts: 2, atMs: 125_000 },
])(
  'it retries an unknown outcome under the same key after attempt $attempts at $atMs, while the service keeps the key',
  (row) => {
    expect(
      pickUnknownStep({
        retry: { kind: 'with-key', windowMs: 86_400_000 },
        hasProbe: false,
        streak: 1,
        attempts: row.attempts,
        firstAttemptAtMs: 0,
        lastAttemptAtMs: 0,
        settlesWithinMs: 60_000,
        nowMs: 5000,
      }),
    ).toStrictEqual({ kind: 'retry', atMs: row.atMs });
  },
);

test('it brings an unknown outcome to the owner once the service no longer keeps the key', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'with-key', windowMs: 60_000 },
      hasProbe: false,
      streak: 1,
      attempts: 1,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      settlesWithinMs: 60_000,
      nowMs: 60_000,
    }),
  ).toStrictEqual({ kind: 'ask', reason: 'key-expired' });
});

test('it brings an unknown outcome to the owner when the retry delay would land past the key window', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'with-key', windowMs: 60_000 },
      hasProbe: false,
      streak: 1,
      attempts: 1,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      settlesWithinMs: 60_000,
      nowMs: 40_000,
    }),
  ).toStrictEqual({ kind: 'ask', reason: 'key-expired' });
});

test('it retries an unknown outcome of a repeatable send after the schedule delay', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'repeatable' },
      hasProbe: false,
      streak: 1,
      attempts: 1,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      settlesWithinMs: 60_000,
      nowMs: 5000,
    }),
  ).toStrictEqual({ kind: 'retry', atMs: 35_000 });
});

test('it probes once the trust time has passed since the attempt started', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'never' },
      hasProbe: true,
      streak: 1,
      attempts: 1,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 2000,
      settlesWithinMs: 60_000,
      nowMs: 5000,
    }),
  ).toStrictEqual({ kind: 'probe', atMs: 62_000 });
});

test('it probes a slow service only once its own settle time has passed', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'never' },
      hasProbe: true,
      streak: 1,
      attempts: 1,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 2000,
      settlesWithinMs: 300_000,
      nowMs: 5000,
    }),
  ).toStrictEqual({ kind: 'probe', atMs: 302_000 });
});

test('it brings the 3rd unknown outcome in a row to the owner whatever the send declares', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'repeatable' },
      hasProbe: true,
      streak: 3,
      attempts: 3,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      settlesWithinMs: 60_000,
      nowMs: 5000,
    }),
  ).toStrictEqual({ kind: 'ask', reason: 'unknown-streak' });
});

test('it brings an unknown outcome of a repeatable send to the owner once the schedule has no attempt left', () => {
  expect(
    pickUnknownStep({
      retry: { kind: 'repeatable' },
      hasProbe: false,
      streak: 1,
      attempts: 5,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      settlesWithinMs: 60_000,
      nowMs: 5000,
    }),
  ).toStrictEqual({ kind: 'ask', reason: 'retries-exhausted' });
});

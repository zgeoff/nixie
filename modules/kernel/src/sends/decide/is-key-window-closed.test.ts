import { expect, test } from 'bun:test';
import { isKeyWindowClosed } from './is-key-window-closed.ts';

test('it closes the window for a retry claimed after the key expired, as after downtime', () => {
  expect(
    isKeyWindowClosed({
      retry: { kind: 'with-key', windowMs: 60_000 },
      hasOnlyRefusals: false,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      ownerRetryAtMs: null,
      nowMs: 70_000,
    }),
  ).toBe(true);
});

test('it keeps the window open for a retry claimed before the key expires', () => {
  expect(
    isKeyWindowClosed({
      retry: { kind: 'with-key', windowMs: 60_000 },
      hasOnlyRefusals: false,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      ownerRetryAtMs: null,
      nowMs: 59_999,
    }),
  ).toBe(false);
});

test('it lets a send go after the window when every attempt so far was refused', () => {
  expect(
    isKeyWindowClosed({
      retry: { kind: 'with-key', windowMs: 60_000 },
      hasOnlyRefusals: true,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 30_000,
      ownerRetryAtMs: null,
      nowMs: 600_000,
    }),
  ).toBe(false);
});

test('it lets the attempt the owner asked for go after the window', () => {
  expect(
    isKeyWindowClosed({
      retry: { kind: 'with-key', windowMs: 60_000 },
      hasOnlyRefusals: false,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 0,
      ownerRetryAtMs: 90_000,
      nowMs: 90_000,
    }),
  ).toBe(false);
});

test('it closes the window again once the attempt the owner asked for has started', () => {
  expect(
    isKeyWindowClosed({
      retry: { kind: 'with-key', windowMs: 60_000 },
      hasOnlyRefusals: false,
      firstAttemptAtMs: 0,
      lastAttemptAtMs: 90_000,
      ownerRetryAtMs: 80_000,
      nowMs: 200_000,
    }),
  ).toBe(true);
});

test.each([{ retry: 'never' }, { retry: 'repeatable' }] as const)(
  'it has no window for a $retry send',
  (row) => {
    expect(
      isKeyWindowClosed({
        retry: { kind: row.retry },
        hasOnlyRefusals: false,
        firstAttemptAtMs: 0,
        lastAttemptAtMs: 0,
        ownerRetryAtMs: null,
        nowMs: 600_000,
      }),
    ).toBe(false);
  },
);

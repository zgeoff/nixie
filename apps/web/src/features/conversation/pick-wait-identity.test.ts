import { expect, test } from 'bun:test';
import { pickWaitIdentity } from './pick-wait-identity.ts';

test('it names a wait to try again by the time of the next try', () => {
  expect(pickWaitIdentity({ reason: 'overloaded', nextAtMs: 1_800_000_000_000 })).toBe(
    1_800_000_000_000,
  );
});

test('it names a wait for what the model needs by the wait itself', () => {
  const wait = { waitsFor: { kind: 'sandbox-host' } } as const;

  expect(pickWaitIdentity(wait)).toBe(wait);
});

test('it answers null for no wait', () => {
  expect(pickWaitIdentity(null)).toBeNull();
});

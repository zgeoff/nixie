import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createPendingChallenges } from './create-pending-challenges.ts';

function setupTest() {
  const clock = createFakeClock({ startMs: 1000 });

  return { clock, pending: createPendingChallenges<string>(() => clock.now()) };
}

test('it gives a challenge to the session that asked, once', () => {
  const ctx = setupTest();

  ctx.pending.add('c-1', 'laptop', 'water the beds');

  expect([ctx.pending.take('c-1', 'laptop'), ctx.pending.take('c-1', 'laptop')]).toStrictEqual([
    { kind: 'taken', asked: 'water the beds' },
    { kind: 'unknown' },
  ]);
});

test("it leaves a challenge alone at another session's try", () => {
  const ctx = setupTest();

  ctx.pending.add('c-1', 'laptop', 'water the beds');

  expect([ctx.pending.take('c-1', 'phone'), ctx.pending.take('c-1', 'laptop')]).toStrictEqual([
    { kind: 'unknown' },
    { kind: 'taken', asked: 'water the beds' },
  ]);
});

test('it says that a challenge lapsed after 5 minutes', () => {
  const ctx = setupTest();

  ctx.pending.add('c-1', 'laptop', 'water the beds');
  ctx.clock.advance(5 * 60 * 1000);

  expect(ctx.pending.take('c-1', 'laptop')).toStrictEqual({ kind: 'lapsed' });
});

test('it keeps the 20 newest challenges of a session, and leaves other sessions theirs', () => {
  const ctx = setupTest();

  ctx.pending.add('phone-1', 'phone', 'sow the peas');

  for (let asked = 1; asked <= 21; asked += 1) {
    ctx.pending.add(`c-${asked}`, 'laptop', 'water the beds');
  }

  expect({
    oldest: ctx.pending.take('c-1', 'laptop').kind,
    next: ctx.pending.take('c-2', 'laptop').kind,
    other: ctx.pending.take('phone-1', 'phone').kind,
  }).toStrictEqual({ oldest: 'unknown', next: 'taken', other: 'taken' });
});

test('it drops the challenges of a session that ended, and no other', () => {
  const ctx = setupTest();

  ctx.pending.add('c-1', 'laptop', 'water the beds');
  ctx.pending.add('c-2', 'phone', 'sow the peas');
  ctx.pending.endSession('laptop');

  expect([ctx.pending.take('c-1', 'laptop'), ctx.pending.take('c-2', 'phone')]).toStrictEqual([
    { kind: 'unknown' },
    { kind: 'taken', asked: 'sow the peas' },
  ]);
});

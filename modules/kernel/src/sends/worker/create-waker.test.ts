import { expect, test } from 'bun:test';
import { createWaker } from './create-waker.ts';

test('it arms a signal that a later wake aborts', () => {
  const waker = createWaker();
  const signal = waker.arm();

  waker.wake();

  expect(signal.aborted).toBe(true);
});

test('it arms an aborted signal after a wake that came while no signal was armed', () => {
  const waker = createWaker();

  waker.arm();
  waker.wake();

  expect(waker.arm().aborted).toBe(true);
});

test('it arms a live signal when nothing woke it since the last arm', () => {
  const waker = createWaker();

  waker.wake();
  waker.arm();

  expect(waker.arm().aborted).toBe(false);
});

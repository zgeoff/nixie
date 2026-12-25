import { expect, test } from 'bun:test';
import { createSessionEnd } from './create-session-end.ts';

test('it aborts the signal of a session that ended, and gives the next one its own', () => {
  const sessionEnd = createSessionEnd();
  const first = sessionEnd.readSignal();

  sessionEnd.begin('session-1');
  sessionEnd.end();
  sessionEnd.begin('session-2');

  const second = sessionEnd.readSignal();

  expect([first.aborted, second.aborted]).toStrictEqual([true, false]);
});

test('it counts another session as the end of the one before', () => {
  const sessionEnd = createSessionEnd();
  const first = sessionEnd.readSignal();

  sessionEnd.begin('session-1');
  sessionEnd.begin('session-2');

  const second = sessionEnd.readSignal();

  expect([first.aborted, second.aborted]).toStrictEqual([true, false]);
});

test('it ends nothing when the same session begins again, as after a lock', () => {
  const sessionEnd = createSessionEnd();
  const signal = sessionEnd.readSignal();

  sessionEnd.begin('session-1');
  sessionEnd.begin('session-1');

  expect(signal.aborted).toBeFalse();
  expect(sessionEnd.readSignal()).toBe(signal);
});

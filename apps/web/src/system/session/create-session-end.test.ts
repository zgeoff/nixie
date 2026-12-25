import { expect, mock, test } from 'bun:test';
import { createSessionEnd } from './create-session-end.ts';

test('it tells each listener once that the session ended', () => {
  const sessionEnd = createSessionEnd();
  const first = mock(() => {});
  const second = mock(() => {});

  sessionEnd.begin('session-1');
  sessionEnd.subscribe(first);
  sessionEnd.subscribe(second);
  sessionEnd.end();
  sessionEnd.end();

  expect([first.mock.calls, second.mock.calls]).toStrictEqual([[[]], [[]]]);
});

test('it tells nothing to a listener that left', () => {
  const sessionEnd = createSessionEnd();
  const onEnd = mock(() => {});
  const stop = sessionEnd.subscribe(onEnd);

  stop();

  sessionEnd.end();

  expect(onEnd).not.toHaveBeenCalled();
});

test('it counts another session as the end of the one before', () => {
  const sessionEnd = createSessionEnd();
  const onEnd = mock(() => {});

  sessionEnd.begin('session-1');
  sessionEnd.subscribe(onEnd);
  sessionEnd.begin('session-2');

  expect(onEnd).toHaveBeenCalledTimes(1);
});

test('it ends nothing when the same session begins again, as after a lock', () => {
  const sessionEnd = createSessionEnd();
  const onEnd = mock(() => {});

  sessionEnd.begin('session-1');
  sessionEnd.subscribe(onEnd);
  sessionEnd.begin('session-1');

  expect(onEnd).not.toHaveBeenCalled();
});

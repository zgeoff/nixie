import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseTimerClear } from './parse-timer-clear.ts';

test('it reads time.armed, and drops a field it does not know', () => {
  const event = parseTimerClear('time.armed', { name: 'at', timerKey: 'w-1/1000', stale: true });

  expect(event).toStrictEqual({ kind: 'time.armed', clear: { name: 'at', timerKey: 'w-1/1000' } });
});

test('it reads time.cleared, which keeps nothing', () => {
  expect(parseTimerClear('time.cleared', {})).toStrictEqual({ kind: 'time.cleared' });
});

test.each([
  [{ timerKey: 'w-1/1000' }, 'name'],
  [{ name: 'often', timerKey: 'w-1/1000' }, 'name'],
  [{ name: 'at' }, 'timerKey'],
  [null, 'content'],
])('it refuses time.armed with %o, and names the field', (clear, field) => {
  expect(() => parseTimerClear('time.armed', clear)).toThrowWithMessage(
    UnreadableEventError,
    `time.armed has no usable ${field}`,
  );
});

test('it refuses a kind that is no time event', () => {
  expect(() => parseTimerClear('time.slept', {})).toThrow('time.slept is not a time event kind');
});

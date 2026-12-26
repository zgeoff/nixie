import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseDuePayload } from './parse-due-payload.ts';

test('it reads which wait came due, and drops a field it does not know', () => {
  const due = parseDuePayload({ waitID: 'w-1', name: 'repeats', stale: true });

  expect(due).toStrictEqual({ waitID: 'w-1', name: 'repeats' });
});

test.each([
  [{ name: 'at' }, 'waitID'],
  [{ waitID: 'w-1', name: 'often' }, 'name'],
])('it refuses %o, and names the field', (payload, field) => {
  expect(() => parseDuePayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `timers.set has no usable ${field}`,
  );
});

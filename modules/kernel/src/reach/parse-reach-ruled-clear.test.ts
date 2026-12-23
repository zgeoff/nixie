import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseReachRuledClear } from './parse-reach-ruled-clear.ts';

test.each([
  { work: 'garden/water', ruling: 'deny', place: 'digest-1' },
  {
    work: 'garden/water',
    ruling: 'allow',
    place: 'digest-1',
    credits: [{ item: { type: 'garden.rule', id: 'rule-1' }, version: 2 }],
  },
])('it reads %o, and drops a field it does not know', (stored) => {
  const read: unknown = parseReachRuledClear({ ...stored, stale: true });

  expect(read).toStrictEqual(stored);
});

test.each([
  [{ ruling: 'deny', place: 'digest-1' }, 'work'],
  [{ work: 'garden/water', ruling: 'maybe', place: 'digest-1' }, 'ruling'],
  [{ work: 'garden/water', ruling: 'deny' }, 'place'],
])('it refuses %o, and names the field', (stored, field) => {
  expect(() => parseReachRuledClear(stored)).toThrowWithMessage(
    UnreadableEventError,
    `kernel.reach-ruled has no usable ${field}`,
  );
});

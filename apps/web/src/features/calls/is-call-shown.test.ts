import { expect, test } from 'bun:test';
import { isCallShown } from './is-call-shown.ts';

test.each([
  ['idle', false],
  ['asking', false],
  ['connecting', true],
  ['live', true],
  ['reconnecting', true],
  ['ending', true],
  ['ended', false],
] as const)('it answers for a call that is %s with %p', (phase, isShown) => {
  expect(isCallShown(phase)).toBe(isShown);
});

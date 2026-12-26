import { expect, test } from 'bun:test';
import { isBegunStop } from './is-begun-stop.ts';

test('it reads a stop after the action began as begun', () => {
  expect(isBegunStop({ kind: 'stopped', hasBegun: true })).toBe(true);
});

test('it reads a stop before the action began as not begun', () => {
  expect(isBegunStop({ kind: 'stopped', hasBegun: false })).toBe(false);
});

test('it reads an ending that is no stop as not begun', () => {
  expect(isBegunStop({ kind: 'failed', actionID: 'a-1', reason: 'the disk is full' })).toBe(false);
});

import { expect, test } from 'bun:test';
import { isHoldRefusal } from './is-hold-refusal';
import { markHoldRefusal } from './mark-hold-refusal';

test('it finds the error that a step marked as a refusal, and no other', () => {
  const marked = new Error('the route is at its limit');
  const other = new Error('the model failed');

  markHoldRefusal(marked);

  expect([isHoldRefusal(marked), isHoldRefusal(other)]).toStrictEqual([true, false]);
});

test('it marks nothing that is not an object, and finds nothing there', () => {
  markHoldRefusal('a string');

  expect(isHoldRefusal('a string')).toBe(false);
});

import { expect, test } from 'bun:test';
import { formatReleased } from './format-released.ts';

test.each([
  ['approve', 'Approved. nixie no longer holds this.'],
  ['drop', 'nixie no longer holds your answer.'],
])('it calls only an approval approved once nixie no longer holds a %s', (choice, expected) => {
  expect(formatReleased(choice)).toBe(expected);
});

import { expect, test } from 'bun:test';
import { describeUnreadable } from './describe-unreadable.ts';

test.each([
  ['missing', 'No file f-1 is open to this conversation or task. It may have been forgotten.'],
  ['damaged', 'The stored copy of the file f-1 is damaged, so nixie cannot read it.'],
] as const)('it describes a file that reads as %s', (kind, message) => {
  expect(describeUnreadable('f-1', kind)).toBe(message);
});

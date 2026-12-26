import { expect, test } from 'bun:test';
import { pickChangeSince } from './pick-change-since.ts';

test.each([
  ['nothing', 3, 5, null],
  ['the tool', 3, 9, 'tool'],
  ['the address', 9, 5, 'address'],
  ['both, as the address', 9, 10, 'address'],
] as const)('it says that %s changed since the call', (_name, addressSeq, toolSeq, expected) => {
  const server = { addressSeq, toolSeqs: new Map([['prune', toolSeq]]) };

  expect(pickChangeSince(server, 'prune', 7)).toBe(expected);
});

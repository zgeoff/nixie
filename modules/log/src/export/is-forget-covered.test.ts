import { expect, test } from 'bun:test';
import { isForgetCovered } from './is-forget-covered';

test.each([
  { name: 'a named key', keyID: 'key-a', thread: null, covered: true },
  { name: 'a key in a named family', keyID: 'family-b/key-c', thread: null, covered: true },
  { name: 'the family key itself', keyID: 'family-b', thread: null, covered: true },
  {
    name: 'a key whose name only starts like a family',
    keyID: 'family-bx',
    thread: null,
    covered: false,
  },
  { name: 'a key in a named thread', keyID: 'key-z', thread: 'thread-d', covered: true },
  { name: 'a key outside every forget', keyID: 'key-z', thread: 'thread-y', covered: false },
  { name: 'a record with no key or thread', keyID: null, thread: null, covered: false },
])('it decides $name is covered: $covered', (row) => {
  const coverage = {
    keyIDs: new Set(['key-a']),
    families: ['family-b'],
    threads: new Set(['thread-d']),
  };

  expect(isForgetCovered(row.keyID, row.thread, coverage)).toBe(row.covered);
});

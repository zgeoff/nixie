import { expect, test } from 'bun:test';
import { collectNameLists } from './collect-name-lists.ts';

test('it starts another list where the next name would pass 512 KiB, and splits none', () => {
  const lists = collectNameLists(['a'.repeat(500_000), 'b'.repeat(24_288), 'c']);

  expect(lists.map((list) => list.byteLength)).toStrictEqual([524_288, 1]);
});

test('it makes no list of no names', () => {
  expect(collectNameLists([])).toStrictEqual([]);
});

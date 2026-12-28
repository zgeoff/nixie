import { expect, test } from 'bun:test';
import { pickPageItems } from './pick-page-items.ts';

// Two runs of history that take turns in the log.
function setupTest() {
  return { own: [{ seq: 1 }, { seq: 4 }, { seq: 5 }], published: [{ seq: 2 }, { seq: 3 }] };
}

test.each<[string, boolean, readonly number[]]>([
  ['keeps the newest of both on a page read from the end', true, [3, 4, 5]],
  ['keeps the oldest of both on a page read from the start', false, [1, 2, 3]],
])('it %s', (_name, isFromEnd, expected) => {
  const runs = setupTest();
  const page = pickPageItems(runs.own, runs.published, { limit: 3, isFromEnd });

  expect(page.map((item) => item.seq)).toStrictEqual([...expected]);
});

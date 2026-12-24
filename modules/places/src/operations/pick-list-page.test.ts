import { expect, test } from 'bun:test';
import { pickListPage } from './pick-list-page.ts';
import type { ListPage } from './pick-list-page.ts';

test.each<[string, string | undefined, number, ListPage<{ id: string }> | null]>([
  ['the first page', undefined, 2, { items: [{ id: 'a' }, { id: 'b' }], nextAfter: 'b' }],
  ['the last page', 'b', 2, { items: [{ id: 'c' }], nextAfter: null }],
  ['a page that ends the list', 'a', 2, { items: [{ id: 'b' }, { id: 'c' }], nextAfter: null }],
  ['nothing after the last item', 'c', 2, { items: [], nextAfter: null }],
  ['null for an ID that is gone', 'z', 2, null],
])('#pickListPage gives %s', (_title, after, limit, expected) => {
  expect(pickListPage([{ id: 'a' }, { id: 'b' }, { id: 'c' }], after, limit)).toStrictEqual(
    expected,
  );
});

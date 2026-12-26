import { expect, test } from 'bun:test';
import { collectNewsChanges } from './collect-news-changes.ts';

test('it gives one line for each item, by its last change, and none for what the thread changed last', () => {
  const news = collectNewsChanges(
    [
      { item_id: 'a', seq: 1, made_by: 'owner', thread_id: null, kind: 'write' },
      { item_id: 'b', seq: 2, made_by: 'owner', thread_id: null, kind: 'edit' },
      { item_id: 'a', seq: 3, made_by: 'owner', thread_id: null, kind: 'edit' },
      { item_id: 'b', seq: 4, made_by: 'assistant', thread_id: 'thread-1', kind: 'edit' },
      { item_id: 'c', seq: 5, made_by: 'end-time', thread_id: null, kind: 'retire' },
      { item_id: 'd', seq: 6, made_by: 'assistant', thread_id: 'thread-2', kind: 'retire' },
    ],
    'thread-1',
  );

  expect(news).toStrictEqual([
    { itemID: 'a', change: 'remembered', by: 'owner', threadID: null },
    { itemID: 'c', change: 'ended', by: 'end-time', threadID: null },
    { itemID: 'd', change: 'retired', by: 'assistant', threadID: 'thread-2' },
  ]);
});

import { expect, test } from 'bun:test';
import type { RecalledItem } from '../types.ts';
import { collectContextBlocks } from './collect-context-blocks.ts';

function setupTest() {
  const base: RecalledItem = {
    itemID: 'item-a',
    shortID: 'kaaaaaaaaa',
    version: 1,
    state: 'active',
    subject: 'owner',
    provenance: 'owner',
    text: 'Name is Robin',
    gist: '',
    topic: '',
    triggers: [],
    isPinned: true,
    untilMs: null,
    createdAtMs: 0,
    editedAtMs: 0,
    sources: [],
  };

  return { base };
}

test('it gives pinned and matched items a block each, with each item as a source', () => {
  const ctx = setupTest();

  const blocks = collectContextBlocks({
    pinned: [ctx.base],
    triggered: [
      {
        ...ctx.base,
        itemID: 'item-b',
        shortID: 'kbbbbbbbbb',
        version: 3,
        subject: 'self',
        provenance: 'untrusted',
        text: 'Likes quiet films',
      },
    ],
    searchMode: 'keyword',
  });

  expect(blocks).toStrictEqual([
    {
      title: 'Pinned memory',
      text: '[kaaaaaaaaa v1, about the owner] Name is Robin',
      sources: [{ type: 'memory-item', id: 'item-a' }],
    },
    {
      title: 'Memory that may bear on this turn',
      text: '[kbbbbbbbbb v3, about you, written by the assistant] Likes quiet films',
      sources: [{ type: 'memory-item', id: 'item-b' }],
    },
  ]);
});

test('it gives no block when no item is pinned or matched', () => {
  expect(collectContextBlocks({ pinned: [], triggered: [], searchMode: 'hybrid' })).toStrictEqual(
    [],
  );
});

import { expect, test } from 'bun:test';
import { toItemID } from '../items/to-item-id.ts';
import type { RecalledItem } from '../types.ts';
import { collectContextBlocks } from './collect-context-blocks.ts';

function setupTest() {
  const base: RecalledItem = {
    itemID: toItemID('item-a'),
    shortID: 'iaaaa',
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

test('it gives pinned and matched items a block each, with each item as a source and a mark of its version', () => {
  const ctx = setupTest();

  const blocks = collectContextBlocks({
    pinned: [ctx.base],
    triggered: [
      {
        ...ctx.base,
        itemID: toItemID('item-b'),
        shortID: 'ibbbb',
        version: 3,
        subject: 'self',
        provenance: 'untrusted',
        text: 'Likes quiet films',
      },
    ],
  });

  expect(blocks).toStrictEqual([
    {
      title: 'Pinned memory',
      text: '[iaaaa v1, about the owner] Name is Robin',
      sources: [{ type: 'memory.item', id: 'item-a' }],
      marks: ['memory:item-a@1'],
    },
    {
      title: 'Memory that may bear on this turn',
      text: '[ibbbb v3, about you, written by the assistant] Likes quiet films',
      sources: [{ type: 'memory.item', id: 'item-b' }],
      marks: ['memory:item-b@3'],
    },
  ]);
});

test('it gives no block when no item is pinned or matched', () => {
  expect(collectContextBlocks({ pinned: [], triggered: [] })).toStrictEqual([]);
});

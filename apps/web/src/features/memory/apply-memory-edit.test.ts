import { expect, test } from 'bun:test';
import { applyMemoryEdit } from './apply-memory-edit.ts';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it changes the words that the edit holds, and keeps the others', () => {
  const item = buildMockMemoryItem({ untilMs: 1_800_000_000_000 });
  const edit = { itemID: 'item-1', version: 2, topic: 'balcony', triggers: ['frost'] };

  expect(applyMemoryEdit(item, edit, 3)).toStrictEqual(
    buildMockMemoryItem({
      untilMs: 1_800_000_000_000,
      version: 3,
      topic: 'balcony',
      triggers: ['frost'],
    }),
  );
});

test('it drops the end time when the edit takes it away', () => {
  const item = buildMockMemoryItem({ untilMs: 1_800_000_000_000 });

  expect(applyMemoryEdit(item, { itemID: 'item-1', version: 2, until: null }, 3)).toStrictEqual(
    buildMockMemoryItem({ version: 3, untilMs: null }),
  );
});

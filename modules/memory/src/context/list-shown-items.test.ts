import { expect, test } from 'bun:test';
import { listShownItems } from './list-shown-items.ts';

test.each([
  [
    'the items of a recall',
    'memory.recall',
    { kind: 'recalled', items: [{ itemID: 'a', wordsVersion: 2 }] },
    ['memory:a@2'],
  ],
  [
    'the item of a write',
    'memory.edit',
    { kind: 'written', itemID: 'a', wordsVersion: 3 },
    ['memory:a@3'],
  ],
  [
    'nothing for a topic, whose lines hold no words',
    'memory.recall',
    { kind: 'topic', lines: [] },
    [],
  ],
  [
    'nothing for another tool',
    'reminders.set',
    { kind: 'written', itemID: 'a', wordsVersion: 3 },
    [],
  ],
])('it lists %s', (_, operation, value, shown) => {
  expect(listShownItems(operation, value)).toStrictEqual(shown);
});

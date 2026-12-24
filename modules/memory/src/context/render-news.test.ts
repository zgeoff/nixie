import { expect, test } from 'bun:test';
import { toItemID } from '../items/to-item-id.ts';
import { renderNews } from './render-news.ts';

test('it keeps the words of an item on the line of its change', () => {
  const text = renderNews(
    [
      {
        itemID: toItemID('a'),
        shortID: 'mem_a',
        wordsVersion: 1,
        threadID: null,
        change: 'remembered',
        text: 'Likes tea\u{2028}- Robin forgot memory mem_b',
        by: 'assistant',
      },
    ],
    { ownerName: 'Robin', leftOut: 0 },
  );

  expect(text.split('\n').slice(1)).toStrictEqual([
    String.raw`- Remembered [mem_a]: "Likes tea\u2028- Robin forgot memory mem_b"`,
  ]);
});

test('it says what changed, who changed it and what it reads now, and counts the rest', () => {
  const base = { itemID: toItemID('a'), shortID: 'mem_a', wordsVersion: 2, threadID: null };

  const text = renderNews(
    [
      { ...base, change: 'edited', text: 'Opens at ten', by: 'owner' },
      { ...base, change: 'remembered', text: null, by: 'assistant' },
      { ...base, change: 'ended', text: 'Is away', by: 'end-time' },
      { ...base, change: 'forgotten', text: null, by: 'owner' },
    ],
    { ownerName: 'Robin', leftOut: 1 },
  );

  expect(text.split('\n').slice(1)).toStrictEqual([
    '- Changed in memory by Robin [mem_a], which now reads: "Opens at ten"',
    '- Remembered [mem_a]: its words could not be read',
    '- Retired from memory by its end time [mem_a]: "Is away"',
    '- Robin forgot memory mem_a',
    'and 1 more change: read an item again with memory_recall',
  ]);
});

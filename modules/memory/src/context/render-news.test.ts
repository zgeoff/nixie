import { expect, test } from 'bun:test';
import { toItemID } from '../items/to-item-id.ts';
import { renderNews } from './render-news.ts';

test('it says what changed, who changed it and what it reads now', () => {
  const base = {
    itemID: toItemID('a'),
    shortID: 'mem_a',
    wordsVersion: 2,
    untilMs: null,
    threadID: null,
  };

  const text = renderNews(
    [
      { ...base, change: 'edited', text: 'Opens at ten', by: 'owner' },
      { ...base, change: 'remembered', text: null, by: 'assistant' },
      { ...base, change: 'ended', text: 'Is away', untilMs: 7, by: 'end-time' },
      { ...base, change: 'forgotten', text: null, by: 'owner' },
    ],
    { ownerName: 'Robin', newFence: () => 'f1', formatTime: (atMs) => `time ${atMs}` },
  );

  expect(text.split('\n').slice(1)).toStrictEqual([
    '- Changed in memory by Robin [mem_a], which now reads: <memory-text fence="f1">',
    'Opens at ten',
    '</memory-text fence="f1">',
    '- Remembered [mem_a]: its words could not be read',
    '- Lapsed from memory [mem_a], set to last until time 7: <memory-text fence="f1">',
    'Is away',
    '</memory-text fence="f1">',
    '- Robin forgot memory mem_a',
  ]);
});

test('it names every change, however many there are', () => {
  const items = Array.from({ length: 30 }, (_unused, index) => ({
    itemID: toItemID(`item-${index}`),
    shortID: `mem_${index}`,
    change: 'forgotten' as const,
    wordsVersion: null,
    text: null,
    untilMs: null,
    by: 'owner' as const,
    threadID: null,
  }));

  const text = renderNews(items, {
    ownerName: 'Robin',
    newFence: () => 'f1',
    formatTime: String,
  });

  expect(text.split('\n').slice(1)).toStrictEqual(
    items.map((item) => `- Robin forgot memory ${item.shortID}`),
  );
});

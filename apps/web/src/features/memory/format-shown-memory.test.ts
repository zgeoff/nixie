import { expect, test } from 'bun:test';
import { formatShownMemory } from './format-shown-memory.ts';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it shows the text as it was at the version shown', () => {
  const item = buildMockMemoryItem({
    text: 'Waters the ferns on Tuesdays',
    history: [
      {
        version: 1,
        isRemoved: false,
        atMs: 1,
        actorID: 'actor-you',
        text: 'Waters the ferns on Mondays\nand the moss',
      },
      {
        version: 2,
        isRemoved: false,
        atMs: 2,
        actorID: 'actor-you',
        text: 'Waters the ferns on Tuesdays',
      },
    ],
  });

  expect(
    formatShownMemory(
      { id: 'item-1', version: 1 },
      { kind: 'recalled', items: [item], missing: [] },
      false,
    ),
  ).toStrictEqual({
    line: 'm-7 · Waters the ferns on Mondays…',
    text: 'Waters the ferns on Mondays\nand the moss',
  });
});

test('it says that a memory gone since is forgotten', () => {
  expect(
    formatShownMemory(
      { id: 'item-1', version: 1 },
      { kind: 'recalled', items: [], missing: ['item-1'] },
      false,
    ),
  ).toStrictEqual({ line: 'item-1 · forgotten', text: 'It is forgotten.' });
});

test.each([
  [false, 'Loading…'],
  [true, 'Its text did not load.'],
])('it shows no words before they load, and says when they failed to: %p', (isFailed, text) => {
  expect(formatShownMemory({ id: 'item-1', version: 1 }, null, isFailed)).toStrictEqual({
    line: `item-1 · ${text}`,
    text,
  });
});

import { expect, test } from 'bun:test';
import { rankMemories } from './rank-memories.ts';
import type { RememberedMemory } from './types.ts';

function setupTest() {
  const plain = {
    isKept: false,
    isPutAway: false,
    learnedAt: '2026-05-01',
    source: 'told',
    topic: 'Garden',
    usedAt: '2026-05-02',
  } as const;

  const memories: readonly RememberedMemory[] = [
    { ...plain, id: 'shade', text: 'Put the ferns in the shade.' },
    { ...plain, id: 'opens', text: 'Fern food goes in the shed.' },
    { ...plain, id: 'said', quote: "the fern's in the hall", text: 'The tall plant is indoors.' },
    { ...plain, id: 'older', text: 'A fern can wait a week.', usedAt: '2026-04-02' },
    { ...plain, id: 'newer', text: 'One fern went next door.', usedAt: '2026-05-09' },
    { ...plain, id: 'time', text: 'Water at 6.15 each night.' },
  ];

  return { memories };
}

test.each([
  ['fern', ['opens', 'newer', 'older', 'shade', 'said']],
  ['ferns', ['shade', 'said']],
  ['FERN shade', ['shade']],
  ['fer', ['opens', 'newer', 'shade', 'said', 'older']],
  ['6.15', ['time']],
  ['fern tractor', []],
  ['  ', []],
])('it ranks the matches for %p', (search, expected) => {
  const ctx = setupTest();

  expect(rankMemories(ctx.memories, search).map((memory) => memory.id)).toStrictEqual(expected);
});

import { match } from 'ts-pattern';
import { buildMemories } from './build-memories.ts';
import { keptMemories } from './kept-memories.ts';
import type { RememberedMemory } from './types.ts';
import { writtenMemories } from './written-memories.ts';

const monthsOfTopics = {
  'Car and bike': 19,
  Family: 37,
  'Films and books': 18,
  Food: 58,
  Football: 22,
  Garden: 31,
  Health: 29,
  Home: 84,
  Money: 41,
  'Notes to myself': 18,
  Shopping: 27,
  'Travel/Lisbon': 17,
  'Travel/Packing': 8,
  'Travel/Passports': 4,
  'Travel/Places you liked': 6,
  'Travel/Trains': 11,
  Work: 73,
  'You and me': 9,
};

const yearsOfTopics = {
  'Car and bike': 101,
  Computers: 100,
  Family: 107,
  'Films and books': 101,
  Food: 107,
  Football: 104,
  Garden: 105,
  Health: 104,
  Home: 108,
  Money: 106,
  Music: 98,
  Neighbours: 98,
  'Notes to myself': 102,
  Pets: 99,
  School: 100,
  Shopping: 103,
  'Spanish class': 98,
  'Travel/Lisbon': 17,
  'Travel/Packing': 8,
  'Travel/Passports': 4,
  'Travel/Places you liked': 6,
  'Travel/Trains': 11,
  Work: 108,
  'You and me': 105,
};

// what the first day, a few months and a few years leave behind, and far more than anyone has
type ExampleSize = 5 | 512 | 2000 | 20_000;

export function buildExampleMemories(size: ExampleSize): readonly RememberedMemory[] {
  return match(size)
    .with(5, () =>
      buildMemories({
        counts: {},
        endingCount: 0,
        guessCount: 0,
        putAwayCount: 0,
        restingCount: 0,
        written: [...keptMemories.slice(0, 2), ...writtenMemories.slice(0, 3)],
      }),
    )
    .with(512, () =>
      buildMemories({
        counts: monthsOfTopics,
        endingCount: 6,
        guessCount: 138,
        putAwayCount: 43,
        restingCount: 71,
        written: [...keptMemories.slice(0, 9), ...writtenMemories],
      }),
    )
    .with(2000, () =>
      buildMemories({
        counts: yearsOfTopics,
        endingCount: 24,
        guessCount: 540,
        putAwayCount: 60,
        restingCount: 410,
        written: [...keptMemories, ...writtenMemories],
      }),
    )
    .with(20_000, () =>
      buildMemories({
        counts: Object.fromEntries(
          Object.entries(yearsOfTopics).map(([topic, count]) => [topic, count * 10]),
        ),
        endingCount: 240,
        guessCount: 5400,
        putAwayCount: 600,
        restingCount: 4100,
        written: [...keptMemories, ...writtenMemories],
      }),
    )
    .exhaustive();
}

import { expect, test } from 'bun:test';
import { pickToldSeq } from './pick-told-seq.ts';

test('it takes the newest shown item of the news', () => {
  expect(pickToldSeq(['memory-news:all@12', 'memory:a@1', 'memory-news:all@48'])).toBe(48);
});

test('it returns null when no news was shown', () => {
  expect(pickToldSeq(['memory:a@1', 'memory-pinned:all@0'])).toBeNull();
});

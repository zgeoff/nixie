import { expect, test } from 'bun:test';
import { formatSearchMode } from './format-search-mode.ts';

test.each([
  ['hybrid', null, null],
  ['keyword', null, null],
  [
    'keyword',
    'rebuilding',
    'The search index is rebuilding, so this search matched keywords only.',
  ],
  ['keyword', 'encoder-failed', 'The meaning search failed, so this search matched keywords only.'],
] as const)('it describes a %s search with fallback %p', (searchMode, fallback, expected) => {
  expect(formatSearchMode({ searchMode, fallback })).toBe(expected);
});

import { expect, test } from 'bun:test';
import { formatSearchMode } from './format-search-mode.ts';

test.each([
  ['a hybrid search', { searchMode: 'hybrid' }, null],
  ['a keyword search', { searchMode: 'keyword' }, null],
  [
    'a search while the index rebuilds',
    { searchMode: 'keyword', fallback: 'rebuilding' },
    'The search index is rebuilding, so this search matched keywords only.',
  ],
  [
    'a search after the meaning search failed',
    { searchMode: 'keyword', fallback: 'encoder-failed' },
    'The meaning search failed, so this search matched keywords only.',
  ],
] as const)('it describes %s', (_case, found, expected) => {
  expect(formatSearchMode(found)).toBe(expected);
});

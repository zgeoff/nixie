import { expect, test } from 'bun:test';
import type { SearchResult } from '../types.ts';
import type { SearchState } from './pick-search-mode.ts';
import { pickSearchMode } from './pick-search-mode.ts';

test.each([
  [
    'no vectoring',
    { isVectoring: false, query: { kind: 'vector', vector: [1] }, hasWaiting: false },
    { mode: 'keyword' },
  ],
  [
    'no encoder',
    { isVectoring: false, query: { kind: 'none', reason: 'no-encoder' }, hasWaiting: true },
    { mode: 'keyword' },
  ],
  [
    'a failed query',
    { isVectoring: true, query: { kind: 'none', reason: 'failed' }, hasWaiting: false },
    { mode: 'keyword', fallback: 'encoder-failed' },
  ],
  [
    'an encoder still loading',
    { isVectoring: true, query: { kind: 'none', reason: 'not-ready' }, hasWaiting: false },
    { mode: 'keyword', fallback: 'rebuilding' },
  ],
  [
    'a query vector with nothing waiting',
    { isVectoring: true, query: { kind: 'vector', vector: [1] }, hasWaiting: false },
    { mode: 'hybrid' },
  ],
  [
    'a query vector while subjects wait',
    { isVectoring: true, query: { kind: 'vector', vector: [1] }, hasWaiting: true },
    { mode: 'hybrid', fallback: 'rebuilding' },
  ],
  [
    'a query of no words to encode',
    { isVectoring: true, query: { kind: 'none', reason: 'no-text' }, hasWaiting: false },
    { mode: 'hybrid' },
  ],
] satisfies readonly [string, SearchState, Pick<SearchResult, 'mode' | 'fallback'>][])(
  'it reports the mode for %s',
  (_, state, expected) => {
    expect(pickSearchMode(state)).toStrictEqual(expected);
  },
);

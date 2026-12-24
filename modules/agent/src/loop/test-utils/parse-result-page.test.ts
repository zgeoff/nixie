import { expect, test } from 'bun:test';
import { parseResultPage } from './parse-result-page.ts';

test('it reads a page of results', () => {
  const page = {
    results: [{ actionID: 'act-1', name: 'dig', atMs: 5, text: null, isCut: false }],
    next: '4',
  };

  expect(parseResultPage(page)).toStrictEqual(page);
});

test('it throws on a value that is no page', () => {
  expect(() => parseResultPage({ results: 'none' })).toThrow();
});

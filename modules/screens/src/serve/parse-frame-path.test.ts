import { expect, test } from 'bun:test';
import { buildFramePath } from './build-frame-path.ts';
import { parseFramePath } from './parse-frame-path.ts';

test('it reads back the address of a file whose name needs a code', () => {
  expect(parseFramePath(buildFramePath('ticket', 'art/tide & moon 100%.svg'))).toStrictEqual({
    ticket: 'ticket',
    path: 'art/tide & moon 100%.svg',
  });
});

test.each(['ticket', 'ticket/'])('it reads %j as a ticket alone', (path) => {
  expect(parseFramePath(path)).toStrictEqual({ ticket: 'ticket', path: null });
});

test.each([
  'ticket/../index.html',
  'ticket/%2e%2e/index.html',
  'ticket/%2E%2E%2Findex.html',
  'ticket/art%2Ficon.png',
  'ticket/art%5Cicon.png',
  'ticket/%00',
  'ticket/%E0%A4%A',
  'ticket//index.html',
  'ticket/art/./icon.png',
  '',
])('it refuses %j', (path) => {
  expect(parseFramePath(path)).toBeNull();
});

import { expect, test } from 'bun:test';
import { buildTree } from './build-tree';

function setupTest() {
  const bytes = new TextEncoder().encode('violet');

  const paint = { put: 'panel', bytes, mediaType: 'text/plain' };

  return paint;
}

test.each([
  '',
  '/root',
  'folder/',
  'folder//name',
  '../name',
  './name',
  'folder/..',
  String.raw`a\b`,
  'C:/item',
  'a\0b',
])('it rejects the path %j', (path) => {
  const paint = setupTest();

  expect(buildTree([], [{ ...paint, put: path }], 'sample')).toStrictEqual({
    error: 'invalid_path',
  });
});

test.each([
  ['edge', 'edge/leaf'],
  ['edge/leaf', 'edge'],
  ['edge', 'edge'],
])('it refuses a move from %s to an occupied path %s', (first, second) => {
  const paint = setupTest();

  expect(
    buildTree(
      [],
      [
        { ...paint, put: first },
        { ...paint, put: 'source' },
        { move: 'source', to: second },
      ],
      'sample',
    ),
  ).toStrictEqual({ error: 'conflict' });
});

test('it refuses linked files', () => {
  const paint = setupTest();
  const linked = { ...paint, link: 'outside' };

  expect(buildTree([], [linked], 'sample')).toStrictEqual({ error: 'invalid_path' });
});

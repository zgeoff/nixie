import { expect, test } from 'bun:test';
import { buildEditedFiles } from './build-edited-files.ts';

test.each([
  '',
  '/root',
  'folder/',
  'folder//name',
  '../name',
  './name',
  'folder/..',
  'folder/./name',
  String.raw`a\b`,
  'C:/item',
  'c:item',
  'a\0b',
])('it refuses to put a file at the path %j', (path) => {
  expect(buildEditedFiles([], [{ put: { path, words: 'violet' } }])).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'invalid-path', path },
  });
});

test('it refuses to move a file to a path that leaves the folder', () => {
  expect(
    buildEditedFiles([{ path: 'panel' }], [{ move: { path: 'panel', to: 'art/../../panel' } }]),
  ).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'invalid-path', path: 'art/../../panel' },
  });
});

test.each([
  ['a file of the same name', 'edge', 'edge'],
  ['a file under it', 'edge/leaf', 'edge'],
  ['a file whose name is one of its folders', 'edge', 'edge/leaf'],
])('it refuses a move to a path taken by %s', (_what, held, to) => {
  expect(
    buildEditedFiles([{ path: held }, { path: 'source' }], [{ move: { path: 'source', to } }]),
  ).toStrictEqual({ kind: 'refused', refusal: { kind: 'path-taken', path: to } });
});

test('it refuses a new file under the path of another file', () => {
  expect(buildEditedFiles([{ path: 'edge' }], [{ put: { path: 'edge/leaf' } }])).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'path-taken', path: 'edge/leaf' },
  });
});

test.each([
  ['a removal', { remove: { path: 'absent' } }],
  ['a move', { move: { path: 'absent', to: 'panel' } }],
])('it refuses %s of a file that is not there', (_what, step) => {
  expect(buildEditedFiles([{ path: 'panel' }], [step])).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'no-file', path: 'absent' },
  });
});

test('it applies each step to the result of the one before it, and lists the files by path', () => {
  expect(
    buildEditedFiles(
      [
        { path: 'panel', words: 'violet' },
        { path: 'old', words: 'grey' },
      ],
      [
        { remove: { path: 'old' } },
        { put: { path: 'old/shade', words: 'slate' } },
        { put: { path: 'panel', words: 'teal' } },
        { move: { path: 'panel', to: 'art/panel' } },
      ],
    ),
  ).toStrictEqual({
    kind: 'edited',
    files: [
      { path: 'art/panel', words: 'teal' },
      { path: 'old/shade', words: 'slate' },
    ],
  });
});

test('it tells two paths apart by their case', () => {
  expect(
    buildEditedFiles([{ path: 'panel' }], [{ move: { path: 'panel', to: 'Panel' } }]),
  ).toStrictEqual({ kind: 'edited', files: [{ path: 'Panel' }] });
});

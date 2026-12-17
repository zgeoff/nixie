import { expect, test } from 'bun:test';
import { buildNotesRead } from './build-notes-read.ts';

test('it reads the whole notebook through notebook.list when nothing is searched', () => {
  expect(buildNotesRead({}, 50)).toStrictEqual({
    operation: 'notebook.list',
    input: { include: 'current', limit: 50 },
  });
});

test('it reads retired notes too through notebook.list when the owner asks for them', () => {
  expect(buildNotesRead({ retired: true }, 50)).toStrictEqual({
    operation: 'notebook.list',
    input: { include: 'all', limit: 50 },
  });
});

test('it searches through notebook.find when the owner gives text', () => {
  expect(buildNotesRead({ query: 'ferns' }, 50)).toStrictEqual({
    operation: 'notebook.find',
    input: { text: 'ferns', include: 'current', limit: 50 },
  });
});

test('it searches through notebook.find when the owner gives a tag', () => {
  expect(buildNotesRead({ tag: 'garden', retired: true }, 50)).toStrictEqual({
    operation: 'notebook.find',
    input: { tag: 'garden', include: 'all', limit: 50 },
  });
});

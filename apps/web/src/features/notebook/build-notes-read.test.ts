import { expect, test } from 'bun:test';
import { buildNotesRead } from './build-notes-read.ts';

test('it lists the notes when you look for no words', () => {
  expect(buildNotesRead({ tags: 'garden, beds', retired: true })).toStrictEqual({
    operation: 'notebook.list',
    input: { include: 'all', tags: ['garden', 'beds'] },
  });
});

test('it finds notes by your words', () => {
  expect(buildNotesRead({ query: 'ferns' })).toStrictEqual({
    operation: 'notebook.find',
    input: { query: 'ferns', include: 'current' },
  });
});

test('it lists current notes by default', () => {
  expect(buildNotesRead({})).toStrictEqual({
    operation: 'notebook.list',
    input: { include: 'current' },
  });
});

test('it lists the notes of one agent when you pick it', () => {
  expect(buildNotesRead({ whose: 'agent-2' })).toStrictEqual({
    operation: 'notebook.list',
    input: { include: 'current', whose: { agentID: 'agent-2' } },
  });
});

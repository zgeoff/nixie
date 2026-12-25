import { expect, test } from 'bun:test';
import { buildMockReadNote } from './build-mock-read-note.ts';

test('it builds a plain note with the fields you give it', () => {
  expect(buildMockReadNote({ title: 'Beds' })).toMatchObject({
    kind: 'note',
    title: 'Beds',
    isPrivate: false,
  });
});

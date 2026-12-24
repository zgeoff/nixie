import { expect, test } from 'bun:test';
import { renderWithNote } from './render-with-note.ts';

test.each([
  ['the sentence alone with no note', undefined, 'Declined.'],
  ['the note word for word after the sentence', 'Wait for spring.', 'Declined. Wait for spring.'],
])('it gives %s', (_title, note, expected) => {
  expect(renderWithNote('Declined.', note)).toStrictEqual(expected);
});

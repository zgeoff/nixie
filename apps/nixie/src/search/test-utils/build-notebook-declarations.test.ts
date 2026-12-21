import { expect, test } from 'bun:test';
import { buildNotebookDeclarations } from './build-notebook-declarations.ts';

test('it declares the note text for keywords and vectors', () => {
  const [declaration] = buildNotebookDeclarations('pins');

  expect([
    declaration?.kind,
    declaration?.keywords?.({ text: 'boiler' }, {}),
    declaration?.vectors?.({ other: 1 }, {}),
  ]).toStrictEqual(['pins.note-written', 'boiler', null]);
});

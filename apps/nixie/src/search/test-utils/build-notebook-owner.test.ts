import { expect, test } from 'bun:test';
import { buildNotebookOwner } from './build-notebook-owner.ts';

test('it declares the note text for keywords and vectors', () => {
  const owner = buildNotebookOwner('pins');
  const [declaration] = owner.declarations;

  expect([
    owner.owner,
    declaration?.kind,
    declaration?.keywords?.({ text: 'boiler' }),
    declaration?.vectors?.({ other: 1 }),
  ]).toStrictEqual(['pins', 'pins.note-written', 'boiler', null]);
});

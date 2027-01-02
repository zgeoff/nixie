import { expect, test } from 'bun:test';
import type { WebModule } from '../modules/types.ts';
import { formatCardTitle } from './format-card-title.ts';

function setupTest() {
  const notebook: WebModule<string> = {
    name: 'notebook',
    nav: [],
    approval: {
      operation: 'notebook.forget',
      label: 'Note',
      preview: (fields) => (fields.length === 0 ? null : 'Forget the tomatoes'),
      Field: () => null,
    },
  };

  return { notebook };
}

test('it titles a card with the words of the module that owns the operation', () => {
  const ctx = setupTest();

  const title = formatCardTitle([ctx.notebook], 'notebook.forget', {
    sentence: 'Forget a note',
    fields: [{ label: 'Note', value: 'Tomatoes' }],
  });

  expect(title).toBe('Forget the tomatoes');
});

test('it titles a card with its sentence when the module has no words for it', () => {
  const ctx = setupTest();

  const title = formatCardTitle([ctx.notebook], 'notebook.forget', {
    sentence: 'Forget a note',
    fields: [],
  });

  expect(title).toBe('Forget a note');
});

test('it titles a card with its sentence when no module owns the operation', () => {
  expect(formatCardTitle([], 'notebook.forget', { sentence: 'Forget a note', fields: [] })).toBe(
    'Forget a note',
  );
});

test('it titles a card that nixie could not draw with the operation', () => {
  const ctx = setupTest();

  expect(formatCardTitle([ctx.notebook], 'notebook.forget', null)).toBe('notebook.forget');
});

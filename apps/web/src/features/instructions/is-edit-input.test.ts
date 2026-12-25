import { expect, test } from 'bun:test';
import { isEditInput } from './is-edit-input.ts';

test.each([
  { title: 'an edit of a new prompt', value: { prompt: 'session', version: null }, isEdit: true },
  { title: 'an edit of a version', value: { prompt: 'persona', version: 2 }, isEdit: true },
  { title: 'no version', value: { prompt: 'persona' }, isEdit: false },
  { title: 'no prompt', value: { version: 2 }, isEdit: false },
  { title: 'a text', value: 'persona', isEdit: false },
])('it tells whether $title is the input of an edit', (row) => {
  expect(isEditInput(row.value)).toBe(row.isEdit);
});

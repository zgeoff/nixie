import { expect, test } from 'bun:test';
import { hasClearingEdit } from './has-clearing-edit.ts';

test.each([
  { paths: [], isClearing: false },
  { paths: ['subject'], isClearing: false },
  { paths: ['subject', 'text'], isClearing: true },
])('it says whether edits of $paths take something else out', (row) => {
  expect(
    hasClearingEdit(
      [
        { label: 'Subject', value: 'Seeds', edit: { kind: 'text', path: ['subject'] } },
        { label: 'Text', value: 'Hi', edit: { kind: 'text', path: ['text'], clears: [['html']] } },
        { label: 'As HTML', html: '<p>Hi</p>' },
      ],
      row.paths.map((name) => ({ path: [name], value: 'Hello' })),
    ),
  ).toBe(row.isClearing);
});

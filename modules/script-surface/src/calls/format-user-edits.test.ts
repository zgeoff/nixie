import { expect, test } from 'bun:test';
import { formatUserEdits } from './format-user-edits.ts';

test('it gives each value that the user changed', () => {
  const said = formatUserEdits(
    [
      { path: ['bed'], label: 'Bed', value: 'north' },
      { path: ['note'], label: 'Note', value: 'mind the frost' },
    ],
    'Robin',
  );

  expect(said).toBe(
    'Robin changed it before approving it, to Bed: "north", Note: "mind the frost"',
  );
});

test('it says nothing of a call that the user left as it was', () => {
  expect(formatUserEdits([], 'Robin')).toBeNull();
});

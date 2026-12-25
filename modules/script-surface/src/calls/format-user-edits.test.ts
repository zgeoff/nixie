import { expect, test } from 'bun:test';
import { formatUserEdits } from './format-user-edits.ts';

test('it gives each value that the user changed, and names a private one alone', () => {
  const said = formatUserEdits(
    [
      { path: ['bed'], label: 'Bed', value: 'north' },
      { path: ['note'], label: 'Note', isPrivate: true },
    ],
    'Robin',
  );

  expect(said).toBe('Robin changed it before approving it, to Bed: "north", Note (private)');
});

test('it says nothing of a call that the user left as it was', () => {
  expect(formatUserEdits([], 'Robin')).toBeNull();
});

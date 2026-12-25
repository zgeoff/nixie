import { expect, test } from 'bun:test';
import { renderPlansLine } from './render-plans-line.ts';

test('it says that no plan is signed in when none is connected', () => {
  expect(renderPlansLine([])).toBe('No plan is signed in.');
});

test('it says of each plan whether it is signed in or needs a new sign-in', () => {
  const line = renderPlansLine([
    { name: 'The orchard plan', state: 'connected' },
    { name: 'The meadow plan', state: 'ended' },
    { name: 'The hedge plan', state: 'key-refused' },
  ]);

  expect(line).toBe(
    'The orchard plan: signed in. The meadow plan: needs a new sign-in. The hedge plan: needs a new sign-in.',
  );
});

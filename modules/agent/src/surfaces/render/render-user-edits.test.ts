import { expect, test } from 'bun:test';
import { renderUserEdits } from './render-user-edits.ts';

test('it gives each new value on a line of its own', () => {
  const text = renderUserEdits(
    [
      { path: ['at'], label: 'When', value: '10:00' },
      { path: ['why'], label: 'Why', value: 'It rains at nine' },
    ],
    'your human',
  );

  expect(text).toBe(
    'Your human changed this call before approving it. The new values are:\n- When: "10:00"\n- Why: "It rains at nine"',
  );
});

test('it says nothing for a call that ran as the assistant wrote it', () => {
  const text = renderUserEdits([], 'your human');

  expect(text).toBeNull();
});

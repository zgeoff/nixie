import { expect, test } from 'bun:test';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { renderUserEdits } from './render-user-edits.ts';

test('it gives each new value on a line of its own, and names a private line alone', () => {
  const text = renderUserEdits(
    {
      kind: 'failed',
      actionID: toTagged<ActionID>('a1'),
      reason: 'the hose burst',
      edits: [
        { path: ['at'], label: 'When', value: '10:00' },
        { path: ['why'], label: 'Why', isPrivate: true },
      ],
    },
    'your human',
  );

  expect(text).toBe(
    'Your human changed this call before approving it. The new values are:\n- When: "10:00"\n- Why: changed, and the new words are private',
  );
});

test('it says nothing for a call that ran as the assistant wrote it', () => {
  const text = renderUserEdits(
    { kind: 'done', actionID: toTagged<ActionID>('a1'), value: null },
    'your human',
  );

  expect(text).toBeNull();
});

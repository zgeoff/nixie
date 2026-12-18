import { expect, test } from 'bun:test';
import { formatRestoreNote } from './format-restore-note.ts';

test('it asks the user to check the tasks of a restored nixie', () => {
  const note = formatRestoreNote([
    {
      subject: { type: 'kernel.everything', id: 'everything' },
      reason: 'kernel.restored',
      sinceMs: 5,
    },
  ]);

  expect(note).toInclude('check them before you resume');
});

test('it says nothing while nixie is only paused', () => {
  const note = formatRestoreNote([
    {
      subject: { type: 'kernel.everything', id: 'everything' },
      reason: 'kernel.paused',
      sinceMs: 5,
    },
  ]);

  expect(note).toBeNull();
});

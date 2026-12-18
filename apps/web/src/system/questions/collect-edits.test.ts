import { expect, test } from 'bun:test';
import { collectEdits } from './collect-edits.ts';

test('it names only the fields whose words changed', () => {
  const edits = collectEdits(
    [
      { label: 'To', value: 'rosa' },
      { label: 'Subject', value: 'Ferns', edit: { path: ['subject'], kind: 'text' } },
      { label: 'Text', value: 'They came.', edit: { path: ['text'], kind: 'text' } },
      { label: 'As it will look', html: '<p>They came.</p>' },
    ],
    new Map([
      ['To', 'ines'],
      ['Subject', 'Ferns'],
      ['Text', 'They came today.'],
    ]),
  );

  expect(edits).toStrictEqual([{ path: ['text'], value: 'They came today.' }]);
});

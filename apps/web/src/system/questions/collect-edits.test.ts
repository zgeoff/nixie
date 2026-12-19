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

test('it sends what the user wrote in a field that has only a form', () => {
  const edits = collectEdits(
    [
      { label: 'Code', edit: { path: ['code'], kind: 'text' } },
      { label: 'Note', edit: { path: ['note'], kind: 'text' } },
    ],
    new Map([
      ['Code', '4821'],
      ['Note', ''],
    ]),
  );

  expect(edits).toStrictEqual([{ path: ['code'], value: '4821' }]);
});

import { expect, test } from 'bun:test';
import { collectEdits } from './collect-edits.ts';
import type { FieldChange, SchemaDraft } from './collect-edits.ts';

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
      ['["subject"]', 'Ferns'],
      ['["text"]', 'They came today.'],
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
      ['["code"]', '4821'],
      ['["note"]', ''],
    ]),
  );

  expect(edits).toStrictEqual([{ path: ['code'], value: '4821' }]);
});

test.each<[string, SchemaDraft, FieldChange[]]>([
  [
    'sends a time that the user picked',
    { kind: 'built', value: 1_800_000_000_000, words: '15 Jan 2027, 08:00 (UTC)' },
    [{ path: ['when', 'at'], value: 1_800_000_000_000 }],
  ],
  ['sends no time that is only half picked', { kind: 'invalid', message: 'Pick a date.' }, []],
])('it %s', (_case, draft, expected) => {
  const edits = collectEdits(
    [{ label: 'When', value: 'once on Friday', edit: { path: ['when', 'at'], kind: 'time' } }],
    new Map(),
    new Map([['["when","at"]', draft]]),
  );

  expect(edits).toStrictEqual(expected);
});

import { expect, test } from 'bun:test';
import { pickFieldDraft } from './pick-field-draft.ts';
import type { QuestionField } from './types.ts';

interface Row {
  readonly name: string;
  readonly field: QuestionField;
  readonly drafts: ReadonlyMap<string, string>;
  readonly isEditing: boolean;
  readonly expected: string | null;
}

test.each<Row>([
  {
    name: 'words while the card is not edited',
    field: { label: 'Text', value: 'They came.', edit: { path: ['text'], kind: 'text' } },
    drafts: new Map(),
    isEditing: false,
    expected: null,
  },
  {
    name: 'words as they were when the edit starts',
    field: { label: 'Text', value: 'They came.', edit: { path: ['text'], kind: 'text' } },
    drafts: new Map(),
    isEditing: true,
    expected: 'They came.',
  },
  {
    name: 'words the user wrote',
    field: { label: 'Text', value: 'They came.', edit: { path: ['text'], kind: 'text' } },
    drafts: new Map([['["text"]', 'They came today.']]),
    isEditing: true,
    expected: 'They came today.',
  },
  {
    name: 'a time while the card is edited',
    field: { label: 'When', value: 'Tomorrow at 9', edit: { path: ['dueAtMs'], kind: 'time' } },
    drafts: new Map(),
    isEditing: true,
    expected: null,
  },
  {
    name: 'words no edit names',
    field: { label: 'To', value: 'rosa' },
    drafts: new Map(),
    isEditing: true,
    expected: null,
  },
  {
    name: 'an empty field that has only a form',
    field: { label: 'Code', edit: { path: ['code'], kind: 'text' } },
    drafts: new Map(),
    isEditing: false,
    expected: '',
  },
  {
    name: 'what the user wrote in a field that has only a form',
    field: { label: 'Code', edit: { path: ['code'], kind: 'text' } },
    drafts: new Map([['["code"]', '4821']]),
    isEditing: false,
    expected: '4821',
  },
])('it picks the form for $name', (row) => {
  expect(pickFieldDraft(row.field, row.drafts, row.isEditing)).toBe(row.expected);
});

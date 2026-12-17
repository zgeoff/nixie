import { expect, test } from 'bun:test';
import { buildEditedInput } from './build-edited-input.ts';

test('#buildEditedInput replaces the value at an editable path and keeps the rest', () => {
  const description = {
    sentence: 'Remind you',
    fields: [{ label: 'Text', value: 'feed the cat', edit: { path: ['text'], kind: 'text' } }],
  } as const;

  expect(
    buildEditedInput({ text: 'feed the cat', dueAtMs: 9000 }, description, [
      { path: ['text'], value: 'feed the dog' },
    ]),
  ).toStrictEqual({
    kind: 'edited',
    input: { text: 'feed the dog', dueAtMs: 9000 },
  });
});

test('#buildEditedInput edits an item inside a list', () => {
  const description = {
    sentence: 'Email',
    fields: [{ label: 'To', value: 'a', edit: { path: ['to', 1], kind: 'text' } }],
  } as const;

  expect(
    buildEditedInput({ to: ['ana@example.test', 'bo@example.test'] }, description, [
      { path: ['to', 1], value: 'cy@example.test' },
    ]),
  ).toStrictEqual({
    kind: 'edited',
    input: { to: ['ana@example.test', 'cy@example.test'] },
  });
});

test('#buildEditedInput leaves the stored input unchanged', () => {
  const stored = { text: 'feed the cat' };

  const description = {
    sentence: 'Remind you',
    fields: [{ label: 'Text', value: 'feed the cat', edit: { path: ['text'], kind: 'text' } }],
  } as const;

  buildEditedInput(stored, description, [{ path: ['text'], value: 'feed the dog' }]);

  expect(stored).toStrictEqual({ text: 'feed the cat' });
});

test.each([
  {
    name: 'a path no field marks editable',
    edits: [{ path: ['dueAtMs'], value: 1 }],
    issuePath: ['dueAtMs'],
    message: 'this field can not be edited',
  },
  {
    name: 'a path edited twice',
    edits: [
      { path: ['text'], value: 'a' },
      { path: ['text'], value: 'b' },
    ],
    issuePath: ['text'],
    message: 'this field is edited more than once',
  },
])('#buildEditedInput refuses $name', (row) => {
  const description = {
    sentence: 'Remind you',
    fields: [{ label: 'Text', value: 'x', edit: { path: ['text'], kind: 'text' } }],
  } as const;

  expect(buildEditedInput({ text: 'x', dueAtMs: 1 }, description, row.edits)).toStrictEqual({
    kind: 'invalid-edit',
    issues: [{ path: row.issuePath, message: row.message }],
  });
});

test('#buildEditedInput refuses an editable path that the input does not hold', () => {
  const description = {
    sentence: 'Email',
    fields: [{ label: 'Cc', value: '', edit: { path: ['cc', 'first'], kind: 'text' } }],
  } as const;

  expect(
    buildEditedInput({ to: 'ana@example.test' }, description, [
      { path: ['cc', 'first'], value: 'bo@example.test' },
    ]),
  ).toStrictEqual({
    kind: 'invalid-edit',
    issues: [{ path: ['cc', 'first'], message: 'this field is not in the input' }],
  });
});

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
    changes: [{ path: ['text'], label: 'Text', value: 'feed the dog' }],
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
    changes: [{ path: ['to', 1], label: 'To', value: 'cy@example.test' }],
  });
});

test('#buildEditedInput takes out each input an edited field clears', () => {
  const description = {
    sentence: 'Send a letter',
    fields: [
      {
        label: 'Text',
        value: 'Hello',
        edit: { path: ['text'], kind: 'text', clears: [['html'], ['look', 'css']] },
      },
      { label: 'As it will look', html: '<p>Hello</p>' },
    ],
  } as const;

  expect(
    buildEditedInput(
      { text: 'Hello', html: '<p>Hello</p>', look: { css: 'p {}', font: 'serif' } },
      description,
      [{ path: ['text'], value: 'Hello again' }],
    ),
  ).toStrictEqual({
    kind: 'edited',
    input: { text: 'Hello again', look: { font: 'serif' } },
    changes: [{ path: ['text'], label: 'Text', value: 'Hello again' }],
  });
});

test('#buildEditedInput keeps a cleared input that the user edited too', () => {
  const description = {
    sentence: 'Send a letter',
    fields: [
      {
        label: 'Text',
        value: 'Hello',
        edit: { path: ['text'], kind: 'text', clears: [['html']] },
      },
      { label: 'HTML', value: '<p>Hello</p>', edit: { path: ['html'], kind: 'text' } },
    ],
  } as const;

  expect(
    buildEditedInput({ text: 'Hello', html: '<p>Hello</p>' }, description, [
      { path: ['text'], value: 'Hi' },
      { path: ['html'], value: '<p>Hi</p>' },
    ]),
  ).toStrictEqual({
    kind: 'edited',
    input: { text: 'Hi', html: '<p>Hi</p>' },
    changes: [
      { path: ['text'], label: 'Text', value: 'Hi' },
      { path: ['html'], label: 'HTML', value: '<p>Hi</p>' },
    ],
  });
});

test('#buildEditedInput clears nothing for a field the user left alone', () => {
  const description = {
    sentence: 'Send a letter',
    fields: [
      {
        label: 'Text',
        value: 'Hello',
        edit: { path: ['text'], kind: 'text', clears: [['html']] },
      },
      { label: 'To', value: 'rosa', edit: { path: ['to'], kind: 'text' } },
    ],
  } as const;

  expect(
    buildEditedInput({ text: 'Hello', html: '<p>Hello</p>', to: 'rosa' }, description, [
      { path: ['to'], value: 'ines' },
    ]),
  ).toStrictEqual({
    kind: 'edited',
    input: { text: 'Hello', html: '<p>Hello</p>', to: 'ines' },
    changes: [{ path: ['to'], label: 'To', value: 'ines' }],
  });
});

test('#buildEditedInput changes and clears nothing for an edit equal to what is there', () => {
  const description = {
    sentence: 'Plan a visit',
    fields: [
      {
        label: 'Place',
        value: 'the pond',
        edit: { path: ['place'], kind: 'schema', schema: {}, clears: [['map']] },
      },
    ],
  } as const;

  expect(
    buildEditedInput({ place: { name: 'pond', side: 'north' }, map: 'pond.png' }, description, [
      { path: ['place'], value: { side: 'north', name: 'pond' } },
    ]),
  ).toStrictEqual({
    kind: 'edited',
    input: { place: { name: 'pond', side: 'north' }, map: 'pond.png' },
    changes: [],
  });
});

test('#buildEditedInput marks what changed on a private line', () => {
  const description = {
    sentence: 'Write a private note',
    fields: [
      { label: 'Text', value: 'a', edit: { path: ['text'], kind: 'text' }, isPrivate: true },
    ],
  } as const;

  expect(
    buildEditedInput({ text: 'a' }, description, [{ path: ['text'], value: 'b' }]),
  ).toStrictEqual({
    kind: 'edited',
    input: { text: 'b' },
    changes: [{ path: ['text'], label: 'Text', value: 'b', isPrivate: true }],
  });
});

test('#buildEditedInput edits a field that has only a form', () => {
  const description = {
    sentence: 'Sign in',
    fields: [{ label: 'Code', edit: { path: ['code'], kind: 'text' } }],
  } as const;

  expect(buildEditedInput({}, description, [{ path: ['code'], value: '4821' }])).toStrictEqual({
    kind: 'edited',
    input: { code: '4821' },
    changes: [{ path: ['code'], label: 'Code', value: '4821' }],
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

test('#buildEditedInput refuses a path through a name that every object has', () => {
  const path = ['__proto__', 'note'];

  const description = {
    sentence: 'Plant a row',
    fields: [{ label: 'Note', value: 'shade', edit: { path, kind: 'text' } }],
  } as const;

  expect(buildEditedInput({}, description, [{ path, value: 'sun' }])).toStrictEqual({
    kind: 'invalid-edit',
    issues: [{ path, message: 'this field is not in the input' }],
  });
});

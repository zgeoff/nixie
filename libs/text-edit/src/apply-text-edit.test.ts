import { expect, test } from 'bun:test';
import { applyTextEdit } from './apply-text-edit.ts';

test.each([
  ['replaces the whole text with a body', { body: 'Sow in May.' }, 'Sow in May.'],
  ['empties the text with an empty body', { body: '' }, ''],
  ['adds to the end', { append: ' Water at dusk.' }, 'Sow in April. Water at dusk.'],
  [
    'replaces a passage that is there once',
    { changes: [{ find: 'April', replace: 'late April' }] },
    'Sow in late April.',
  ],
  [
    'replaces a passage that is the whole text',
    { changes: [{ find: 'Sow in April.', replace: 'Sow in May.' }] },
    'Sow in May.',
  ],
  [
    'removes a passage with an empty replacement',
    { changes: [{ find: ' in April', replace: '' }] },
    'Sow.',
  ],
  [
    'applies each change to the result of the one before it',
    {
      changes: [
        { find: 'April', replace: 'May' },
        { find: 'in May', replace: 'in June' },
      ],
    },
    'Sow in June.',
  ],
  [
    'adds to the end after the changes, which never match what is added',
    { changes: [{ find: 'April', replace: 'May' }], append: ' Not in April.' },
    'Sow in May. Not in April.',
  ],
  [
    'keeps a dollar sequence in a replacement as plain text',
    { changes: [{ find: 'April', replace: '$& and $1' }] },
    'Sow in $& and $1.',
  ],
  ['leaves the text as it is for an edit that asks for nothing', {}, 'Sow in April.'],
])('it %s', (_what, edit, text) => {
  expect(applyTextEdit('Sow in April.', edit, 100)).toStrictEqual({ kind: 'edited', text });
});

test('it replaces every match of a change with all set', () => {
  const edit = { changes: [{ find: 'bed', replace: 'row', all: true }] };

  expect(applyTextEdit('bed 1, bed 2, bed 3', edit, 100)).toStrictEqual({
    kind: 'edited',
    text: 'row 1, row 2, row 3',
  });
});

test.each([
  [
    'a body beside changes',
    { body: 'Sow.', changes: [{ find: 'bed', replace: 'row' }] },
    { kind: 'body-and-changes' },
  ],
  ['a body beside an addition', { body: 'Sow.', append: 'Water.' }, { kind: 'body-and-changes' }],
  [
    'a passage that is not there, by its place from 0',
    {
      changes: [
        { find: 'bed 1', replace: 'row 1' },
        { find: 'bed 1', replace: 'row 1' },
      ],
    },
    { kind: 'no-match', change: 1 },
  ],
  [
    'an empty passage',
    { changes: [{ find: '', replace: 'row', all: true }] },
    { kind: 'no-match', change: 0 },
  ],
  [
    'a passage that is there more than once without all, with the count',
    { changes: [{ find: 'bed', replace: 'row' }] },
    { kind: 'many-matches', change: 0, count: 2 },
  ],
] as const)('it refuses %s', (_what, edit, refusal) => {
  expect(applyTextEdit('bed 1, bed 2', edit, 100)).toStrictEqual({ kind: 'refused', refusal });
});

test('it refuses a passage without all when its matches overlap', () => {
  const edit = { changes: [{ find: '</div></div>', replace: '</div><hr></div>' }] };

  expect(applyTextEdit('<p>Beds</p></div></div></div>', edit, 100)).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'many-matches', change: 0, count: 2 },
  });
});

test('it counts the matches that overlap beside those that do not', () => {
  const edit = { changes: [{ find: '--', replace: '+' }] };

  expect(applyTextEdit('----', edit, 100)).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'many-matches', change: 0, count: 3 },
  });
});

test('it replaces from left to right with all set, and passes over a match that overlaps the one before it', () => {
  const edit = { changes: [{ find: '--', replace: '+', all: true }] };

  expect(applyTextEdit('-----', edit, 100)).toStrictEqual({ kind: 'edited', text: '++-' });
});

test('it finds no match for half of an emoji', () => {
  const edit = { changes: [{ find: '\uD83C', replace: 'row', all: true }] };

  expect(applyTextEdit('🌱', edit, 100)).toStrictEqual({
    kind: 'refused',
    refusal: { kind: 'no-match', change: 0 },
  });
});

test.each([
  ['a body', { body: 'abcdef' }, 'abcdef'],
  ['an addition', { append: 'cdef' }, 'abcdef'],
  ['a change', { changes: [{ find: 'b', replace: 'bcdef' }] }, 'abcdef'],
  [
    'a change that a later one makes short again',
    {
      changes: [
        { find: 'b', replace: 'bcdef' },
        { find: 'bcdef', replace: 'b' },
      ],
    },
    'ab',
  ],
])(
  'it refuses %s that passes the most characters, and takes one that fits',
  (_what, edit, text) => {
    expect({
      over: applyTextEdit('ab', edit, 5),
      exactly: applyTextEdit('ab', edit, 6),
    }).toStrictEqual({
      over: { kind: 'refused', refusal: { kind: 'too-long' } },
      exactly: { kind: 'edited', text },
    });
  },
);

test.each([
  ['a body', '', { body: '🌱🌱🌱' }],
  ['an addition', '🌱', { append: '🌱🌱' }],
  ['a change', '🌱a', { changes: [{ find: 'a', replace: '🌱🌱' }] }],
])('it counts an emoji in %s as one character', (_what, text, edit) => {
  expect({
    over: applyTextEdit(text, edit, 2),
    exactly: applyTextEdit(text, edit, 3),
  }).toStrictEqual({
    over: { kind: 'refused', refusal: { kind: 'too-long' } },
    exactly: { kind: 'edited', text: '🌱🌱🌱' },
  });
});

test('it throws on more changes than one edit may hold', () => {
  const change = { find: 'a', replace: 'a' };

  expect(
    applyTextEdit('a', { changes: Array.from({ length: 50 }, () => change) }, 9),
  ).toStrictEqual({ kind: 'edited', text: 'a' });

  expect(() =>
    applyTextEdit('a', { changes: Array.from({ length: 51 }, () => change) }, 9),
  ).toThrow();
});

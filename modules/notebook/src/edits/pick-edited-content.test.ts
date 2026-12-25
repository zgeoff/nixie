import { expect, test } from 'bun:test';
import type { EditRefusal } from '../refusals/note-refusals.ts';
import { pickEditedContent } from './pick-edited-content.ts';
import type { EditFacts } from './pick-edited-content.ts';

function setupTest() {
  const note = {
    title: 'Beds',
    body: 'Sow beans. Water beans.',
    checklist: null,
    tags: ['garden'],
    isPrivate: false,
    retire: { atMs: 900, setAtMs: 100 },
  };

  const facts = {
    row: { version: 3, isRetired: false, retireAtMs: 900 },
    content: note,
    retireAtMs: undefined,
    maxChars: 40,
    nowMs: 500,
  };

  return { note, facts };
}

test.each<[string, EditFacts['input'], Partial<EditFacts>, EditRefusal]>([
  ['an edit that sets nothing, before it asks for a version', {}, {}, { kind: 'unchanged' }],
  [
    'a body beside an addition, before it asks for a version',
    { body: 'New.', append: ' More.' },
    {},
    { kind: 'body-and-changes' },
  ],
  [
    'more than an addition with no version',
    { append: 'x', title: 'y' },
    {},
    { kind: 'version-required' },
  ],
  ['a new text with no version', { body: 'New.' }, {}, { kind: 'version-required' }],
  [
    'a stale version, before it looks for a match',
    { version: 2, changes: [{ find: 'nothing', replace: 'x' }] },
    {},
    { kind: 'stale', version: 3 },
  ],
  ['a stale addition', { version: 2, append: 'x' }, {}, { kind: 'stale', version: 3 }],
  [
    'a text for a checklist',
    { version: 3, body: 'x' },
    {
      content: {
        title: 'Beds',
        body: null,
        checklist: [{ text: 'Sow', detail: null, section: null, isChecked: false }],
        tags: ['garden'],
        isPrivate: false,
        retire: { atMs: 900, setAtMs: 100 },
      },
    },
    { kind: 'is-checklist' },
  ],
  [
    'a passage that is not there, by its place',
    {
      version: 3,
      changes: [
        { find: 'Sow', replace: 'Plant' },
        { find: 'Sow', replace: 'x' },
      ],
    },
    {},
    { kind: 'no-match', change: 1 },
  ],
  [
    'a passage that is there twice',
    { version: 3, changes: [{ find: 'beans', replace: 'peas' }] },
    {},
    { kind: 'many-matches', change: 0, count: 2 },
  ],
  ['a text past the limit', { append: 'x'.repeat(18) }, {}, { kind: 'too-long', maxChars: 40 }],
  [
    'a text past the limit, before the date of a retired note',
    { version: 3, append: 'x'.repeat(18) },
    { retireAtMs: 950, row: { version: 3, isRetired: true, retireAtMs: null } },
    { kind: 'too-long', maxChars: 40 },
  ],
  [
    'a new date for a retired note',
    { version: 3 },
    { retireAtMs: 950, row: { version: 3, isRetired: true, retireAtMs: null } },
    { kind: 'retired' },
  ],
  [
    'an edit that leaves the note as it was',
    { version: 3, title: 'Beds', tags: ['garden', 'GARDEN'], isPrivate: false },
    { retireAtMs: 900 },
    { kind: 'unchanged' },
  ],
])('it refuses %s', (_what, input, facts, refusal) => {
  const ctx = setupTest();

  expect(pickEditedContent({ ...ctx.facts, ...facts, input })).toStrictEqual({
    kind: 'refused',
    refusal,
  });
});

test.each([
  [
    'adds to the end with no version',
    { append: ' Weed.' },
    {},
    { body: 'Sow beans. Water beans. Weed.' },
  ],
  [
    'applies the changes and then the addition',
    { version: 3, changes: [{ find: 'beans', replace: 'peas', all: true }], append: ' Weed.' },
    {},
    { body: 'Sow peas. Water peas. Weed.' },
  ],
  [
    'replaces the tags, once for each spelling',
    { version: 3, tags: ['a', 'A', 'b'] },
    {},
    { tags: ['a', 'b'] },
  ],
  ['clears the tags', { version: 3, tags: [] }, {}, { tags: [] }],
  ['makes the note private', { version: 3, isPrivate: true }, {}, { isPrivate: true }],
  ['clears the date', { version: 3 }, { retireAtMs: null }, { retire: null }],
  [
    'sets another date',
    { version: 3 },
    { retireAtMs: 950 },
    { retire: { atMs: 950, setAtMs: 500 } },
  ],
  [
    'drops the date of a note that retired on it',
    { version: 3, title: 'Rows' },
    { row: { version: 3, isRetired: true, retireAtMs: null } },
    { title: 'Rows', retire: null },
  ],
  [
    'gives a restored note its old date again',
    { version: 3 },
    { retireAtMs: 900, row: { version: 3, isRetired: false, retireAtMs: null } },
    { retire: { atMs: 900, setAtMs: 500 } },
  ],
])('it %s', (_what, input, facts, changed) => {
  const ctx = setupTest();

  expect(pickEditedContent({ ...ctx.facts, ...facts, input })).toStrictEqual({
    kind: 'edited',
    content: { ...ctx.note, ...changed },
  });
});

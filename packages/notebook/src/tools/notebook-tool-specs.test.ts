import { expect, test } from 'bun:test';
import { NOTEBOOK_TOOL_SPECS } from './notebook-tool-specs.ts';

test('it gives each tool a unique name and closes every object in its input, and offers no tool for old versions', () => {
  const names = NOTEBOOK_TOOL_SPECS.map((spec) => spec.name);

  expect({
    unique: new Set(names).size === names.length,
    closed: NOTEBOOK_TOOL_SPECS.every(
      (spec) =>
        JSON.stringify(spec.inputSchema).split('"type":"object"').length ===
        JSON.stringify(spec.inputSchema).split('"additionalProperties":false').length,
    ),
    operations: NOTEBOOK_TOOL_SPECS.map((spec) => spec.operation),
  }).toStrictEqual({
    unique: true,
    closed: true,
    operations: [
      'notebook.write',
      'notebook.edit',
      'notebook.read',
      'notebook.find',
      'notebook.list',
      'notebook.link',
      'notebook.retire',
      'notebook.forget',
    ],
  });
});

test('it names the note as the source of a write or edit result, whatever the edit made, and nothing for a miss', () => {
  const writes = NOTEBOOK_TOOL_SPECS.filter(
    (spec) => spec.operation === 'notebook.write' || spec.operation === 'notebook.edit',
  );

  const edited = { kind: 'edited', noteID: 'note-a', version: 2 };
  const unchanged = { kind: 'unchanged', noteID: 'note-a', version: 2 };
  const missing = { kind: 'not-found' };

  expect(
    writes.map((spec) => [
      spec.sources?.(edited),
      spec.sources?.(unchanged),
      spec.sources?.(missing),
    ]),
  ).toStrictEqual([
    [[{ type: 'note', id: 'note-a' }], [{ type: 'note', id: 'note-a' }], []],
    [[{ type: 'note', id: 'note-a' }], [{ type: 'note', id: 'note-a' }], []],
  ]);
});

test('it names the read note and the other note of each link as sources of a read result, and nothing for a miss', () => {
  const read = NOTEBOOK_TOOL_SPECS.find((spec) => spec.operation === 'notebook.read');

  const found = {
    kind: 'found',
    note: {
      noteID: 'note-a',
      title: 'Flat',
      links: [
        { fromNoteID: 'note-a', toNoteID: 'note-b', reason: 'same landlord' },
        { fromNoteID: 'note-a', toNoteID: null, reason: 'from a message' },
      ],
      linkedFrom: [{ fromNoteID: 'note-c', toNoteID: 'note-a', reason: 'rent' }],
    },
  };

  expect([read?.sources?.(found), read?.sources?.({ kind: 'not-found' })]).toStrictEqual([
    [
      { type: 'note', id: 'note-a' },
      { type: 'note', id: 'note-b' },
      { type: 'note', id: 'note-c' },
    ],
    [],
  ]);
});

test('it names the notes a link joins as sources of every link result', () => {
  const link = NOTEBOOK_TOOL_SPECS.find((spec) => spec.operation === 'notebook.link');

  expect([
    link?.sources?.({ kind: 'linked', linkID: 'link-a', noteIDs: ['note-a', 'note-b'] }),
    link?.sources?.({ kind: 'not-found', which: 'to', noteIDs: ['note-a'] }),
  ]).toStrictEqual([
    [
      { type: 'note', id: 'note-a' },
      { type: 'note', id: 'note-b' },
    ],
    [{ type: 'note', id: 'note-a' }],
  ]);
});

test('it names each listed or found note as a source of the result', () => {
  const pages = NOTEBOOK_TOOL_SPECS.filter(
    (spec) => spec.operation === 'notebook.list' || spec.operation === 'notebook.find',
  );

  const summaries = [{ noteID: 'note-a' }, { noteID: 'note-b' }];

  expect(pages.map((spec) => spec.sources?.(summaries))).toStrictEqual([
    [
      { type: 'note', id: 'note-a' },
      { type: 'note', id: 'note-b' },
    ],
    [
      { type: 'note', id: 'note-a' },
      { type: 'note', id: 'note-b' },
    ],
  ]);
});

test.each([
  {
    name: 'a private write',
    operation: 'notebook.write',
    input: { title: 'Diary', body: 'Key', isPrivate: true },
    value: { kind: 'written' },
    expected: true,
  },
  {
    name: 'a public write',
    operation: 'notebook.write',
    input: { title: 'Shop', body: 'Oats' },
    value: { kind: 'written' },
    expected: false,
  },
  {
    name: 'an edit that keeps the note as it was',
    operation: 'notebook.edit',
    input: { noteID: 'note-a', body: 'More' },
    value: { kind: 'edited' },
    expected: true,
  },
  {
    name: 'an edit that makes the note public',
    operation: 'notebook.edit',
    input: { noteID: 'note-a', isPrivate: false },
    value: { kind: 'edited' },
    expected: false,
  },
  {
    name: 'a read of a private note',
    operation: 'notebook.read',
    input: { noteID: 'note-a' },
    value: { kind: 'found', note: { isPrivate: true } },
    expected: true,
  },
  {
    name: 'a read of a public note linked to another',
    operation: 'notebook.read',
    input: { noteID: 'note-a' },
    value: {
      kind: 'found',
      note: {
        isPrivate: false,
        links: [{ toNoteID: 'note-b', reason: 'Its key' }],
        linkedFrom: [],
      },
    },
    expected: true,
  },
  {
    name: 'a read of a note another links to',
    operation: 'notebook.read',
    input: { noteID: 'note-a' },
    value: {
      kind: 'found',
      note: { isPrivate: false, links: [], linkedFrom: [{ toNoteID: 'note-a', reason: 'See' }] },
    },
    expected: true,
  },
  {
    name: 'a read of a public note',
    operation: 'notebook.read',
    input: { noteID: 'note-a' },
    value: { kind: 'found', note: { isPrivate: false } },
    expected: false,
  },
  {
    name: 'a list with a private note',
    operation: 'notebook.list',
    input: {},
    value: [{ isPrivate: false }, { isPrivate: true }],
    expected: true,
  },
  {
    name: 'a find of public notes',
    operation: 'notebook.find',
    input: { query: 'oats' },
    value: [{ isPrivate: false }],
    expected: false,
  },
  {
    name: 'a link',
    operation: 'notebook.link',
    input: { fromNoteID: 'note-a' },
    value: { kind: 'linked' },
    expected: true,
  },
  {
    name: 'a retire',
    operation: 'notebook.retire',
    input: { noteID: 'note-a' },
    value: { kind: 'retired' },
    expected: false,
  },
])('it marks $name as private: $expected', (row) => {
  const spec = NOTEBOOK_TOOL_SPECS.find((candidate) => candidate.operation === row.operation);

  expect(spec?.isPrivate?.(row.input, row.value) ?? false).toBe(row.expected);
});

test('it names no source for a retire or forget result, which holds no note text', () => {
  const ends = NOTEBOOK_TOOL_SPECS.filter(
    (spec) => spec.operation === 'notebook.retire' || spec.operation === 'notebook.forget',
  );

  expect(ends.map((spec) => spec.sources?.({ kind: 'retired', noteID: 'note-a' }))).toStrictEqual([
    [],
    [],
  ]);
});

test('it declares the sources of every tool, so no call of its tools counts as untraced', () => {
  expect(NOTEBOOK_TOOL_SPECS.filter((spec) => spec.sources === undefined)).toStrictEqual([]);
});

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

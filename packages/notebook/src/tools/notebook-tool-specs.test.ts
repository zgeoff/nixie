import { expect, test } from 'bun:test';
import { NOTEBOOK_TOOL_SPECS } from './notebook-tool-specs.ts';

test('it gives each tool a unique name and a closed input, and offers no tool for old versions', () => {
  const names = NOTEBOOK_TOOL_SPECS.map((spec) => spec.name);

  expect({
    unique: new Set(names).size === names.length,
    closed: NOTEBOOK_TOOL_SPECS.every((spec) => spec.inputSchema['additionalProperties'] === false),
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

test('it names the written note as the source of a write or edit result, and nothing for a refusal', () => {
  const writes = NOTEBOOK_TOOL_SPECS.filter(
    (spec) => spec.operation === 'notebook.write' || spec.operation === 'notebook.edit',
  );

  const written = { kind: 'edited', noteID: 'note-a', version: 2 };
  const stale = { kind: 'stale', version: 3 };

  expect(writes.map((spec) => [spec.sources?.(written), spec.sources?.(stale)])).toStrictEqual([
    [[{ type: 'note', id: 'note-a' }], []],
    [[{ type: 'note', id: 'note-a' }], []],
  ]);
});

test('it names the read note as the source of a read result, and nothing for a miss', () => {
  const read = NOTEBOOK_TOOL_SPECS.find((spec) => spec.operation === 'notebook.read');

  expect([
    read?.sources?.({ kind: 'found', note: { noteID: 'note-a', title: 'Seeds' } }),
    read?.sources?.({ kind: 'not-found' }),
  ]).toStrictEqual([[{ type: 'note', id: 'note-a' }], []]);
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

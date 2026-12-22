import { expect, test } from 'bun:test';
import { startTestNotebook } from '../test-utils';
import { buildNotebookTools } from './build-notebook-tools';
import { notebookToolNames } from './notebook-tool-names';

test('it builds the 13 tools under their names', async () => {
  const ctx = await startTestNotebook();

  const tools = buildNotebookTools(() => ctx.notebook);

  expect([tools.map((tool) => tool.name), tools]).toStrictEqual([
    [...notebookToolNames],
    expect.toBeArrayOfSize(13),
  ]);
});

test('it reuses the notebook schemas but builds fresh handlers for each tool set', async () => {
  const ctx = await startTestNotebook();

  const first = buildNotebookTools(() => ctx.notebook);
  const second = buildNotebookTools(() => ctx.notebook, 'Europe/Paris');

  const mismatches = first.filter((tool, index) => {
    const other = second[index];

    return tool.input !== other?.input || tool.output !== other.output || tool.run === other.run;
  });

  expect(mismatches.map((tool) => tool.name)).toStrictEqual([]);
});

test.each([
  'notebook.write',
  'notebook.edit',
  'notebook.edit_checklist',
  'notebook.link',
  'notebook.unlink',
  'notebook.retire',
  'notebook.unretire',
])('it declares the write effect and a direct run for %s', async (name) => {
  const ctx = await startTestNotebook();

  const tool = buildNotebookTools(() => ctx.notebook).find((entry) => entry.name === name);

  expect([tool?.declaration.effects, tool?.execution]).toStrictEqual([['write'], 'direct']);
});

test('it treats a permanent note forget as a delete in the calling step', async () => {
  const ctx = await startTestNotebook();

  const tool = buildNotebookTools(() => ctx.notebook).find(
    (entry) => entry.name === 'notebook.forget',
  );

  expect([tool?.declaration.effects, tool?.execution]).toStrictEqual([['delete'], 'direct']);
});

test.each([
  'notebook.read',
  'notebook.read_history',
  'notebook.find',
  'notebook.check',
  'notebook.walk',
])('it declares the read effect and a direct run for %s', async (name) => {
  const ctx = await startTestNotebook();

  const tool = buildNotebookTools(() => ctx.notebook).find((entry) => entry.name === name);

  expect([tool?.declaration.effects, tool?.execution]).toStrictEqual([['read'], 'direct']);
});

test.each([
  ['notebook.read', 'body', 'untrusted'],
  ['notebook.read', 'title', 'untrusted'],
  ['notebook.read', 'links', 'untrusted'],
  ['notebook.read', 'version', 'owner_data'],
  ['notebook.find', 'notes', 'untrusted'],
  ['notebook.find', 'isMeaningPartial', 'owner_data'],
  ['notebook.walk', 'nodes', 'untrusted'],
  ['notebook.walk', 'gone', 'owner_data'],
  ['notebook.write', 'note', 'owner_data'],
  ['notebook.edit', 'version', 'owner_data'],
  ['notebook.forget', 'note', 'owner_data'],
  ['notebook.forget', 'title', 'untrusted'],
  ['notebook.retire', 'note', 'owner_data'],
  ['notebook.retire', 'title', 'untrusted'],
  ['notebook.unretire', 'retiredAt', 'owner_data'],
] as const)('it marks the %s result field %s as %s', async (name, field, mark) => {
  const ctx = await startTestNotebook();

  const tool = buildNotebookTools(() => ctx.notebook).find((entry) => entry.name === name);

  expect(tool?.declaration.results[field]).toBe(mark);
});

test('it describes broken links without suggesting housekeeping', async () => {
  const ctx = await startTestNotebook();

  const check = buildNotebookTools(() => ctx.notebook).find(
    (entry) => entry.name === 'notebook.check',
  );

  expect(check?.description).toInclude('forgotten');
  expect(check?.description).not.toMatch(/orphan|reminder|repeated reason/iu);
});

test.each(['notebook.read', 'notebook.write'])(
  'it leaves placement advice out of %s',
  async (name) => {
    const ctx = await startTestNotebook();

    const tool = buildNotebookTools(() => ctx.notebook).find((entry) => entry.name === name);

    expect(tool?.description).not.toMatch(
      /too unsettled|long thoughts?|short fact|memory\.remember/iu,
    );
  },
);

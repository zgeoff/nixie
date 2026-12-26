import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readImportZones } from './read-import-zones.ts';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'nixie-import-zones-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  return { root, readImportZones: () => readImportZones(root) };
}

test('it reads the rule options of a lint config with comments', async () => {
  const ctx = await setupTest();

  await Bun.write(
    join(ctx.root, '.oxlintrc.json'),
    `{
      // the zones
      "rules": {
        "zgeoff/import-zones": [
          "error",
          {
            "zones": { "lib": ["libs/**"] },
            "edges": [{ "name": "lib", "from": ["lib"], "allow": ["lib"] }]
          }
        ]
      }
    }`,
  );

  const options = await ctx.readImportZones();

  expect(options).toStrictEqual({
    zones: { lib: ['libs/**'] },
    edges: [{ name: 'lib', from: ['lib'], allow: ['lib'] }],
  });
});

test.each([
  { case: 'no import-zones rule', rules: {} },
  { case: 'the rule with no options', rules: { 'zgeoff/import-zones': 'error' } },
  { case: 'no edges', rules: { 'zgeoff/import-zones': ['error', { zones: {} }] } },
  {
    case: 'the rule off',
    rules: { 'zgeoff/import-zones': ['off', { zones: {}, edges: [] }] },
  },
  {
    case: 'a number among the globs of a zone',
    rules: { 'zgeoff/import-zones': ['error', { zones: { lib: [1] }, edges: [] }] },
  },
  {
    case: 'an edge with no name',
    rules: { 'zgeoff/import-zones': ['error', { zones: {}, edges: [{ from: [] }] }] },
  },
  {
    case: 'a number among the zones that an edge covers',
    rules: { 'zgeoff/import-zones': ['error', { zones: {}, edges: [{ name: 'a', from: [1] }] }] },
  },
  {
    case: 'a number in place of the zones that an edge allows',
    rules: {
      'zgeoff/import-zones': ['error', { zones: {}, edges: [{ name: 'a', from: [], allow: 5 }] }],
    },
  },
])('it rejects a lint config with $case', async (row) => {
  const ctx = await setupTest();

  await Bun.write(join(ctx.root, '.oxlintrc.json'), JSON.stringify({ rules: row.rules }));

  await expect(ctx.readImportZones()).rejects.toThrow('must set zgeoff/import-zones to error');
});

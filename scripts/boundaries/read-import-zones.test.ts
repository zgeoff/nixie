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
])('it rejects a lint config with $case', async (row) => {
  const ctx = await setupTest();

  await Bun.write(join(ctx.root, '.oxlintrc.json'), JSON.stringify({ rules: row.rules }));

  expect(ctx.readImportZones()).rejects.toThrow('gives zgeoff/import-zones no zones and edges');
});

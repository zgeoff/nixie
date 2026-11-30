import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { z } from 'zod';

function setupTest() {
  const root = join(import.meta.dir, '..');

  return {
    readExports: async (directory: string) => {
      const manifest = await Bun.file(join(root, directory, 'package.json')).json();

      return z.object({ exports: z.record(z.string(), z.string()) }).parse(manifest).exports;
    },
    probeFile: (directory: string, path: string) => Bun.file(join(root, directory, path)).exists(),
  };
}

test.each([
  'libs/db',
  'libs/egress',
  'libs/wire',
  'modules/connections',
  'modules/connectors',
  'modules/log',
  'modules/policy',
  'modules/sessions',
  'modules/tasks',
  'modules/tools',
  'modules/triggers',
])(
  'it exposes %s through subpaths only, each pointing at a file that exists',
  async (directory) => {
    const ctx = setupTest();

    const exposed = await ctx.readExports(directory);

    const probes = await Promise.all(
      Object.entries(exposed).map(async ([subpath, path]) => ({
        subpath,
        found: await ctx.probeFile(directory, path),
      })),
    );

    expect(Object.keys(exposed)).not.toContain('.');
    expect(probes.filter((probe) => !probe.found)).toStrictEqual([]);
  },
);

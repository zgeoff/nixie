import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { z } from 'zod';

function setupTest() {
  const root = join(import.meta.dir, '..');

  return {
    readExports: async (directory: string) => {
      const manifest: unknown = await Bun.file(join(root, directory, 'package.json')).json();

      return z.object({ exports: z.record(z.string(), z.string()) }).parse(manifest).exports;
    },
    entryPath: (subpath: string) => {
      const name = subpath.slice('./'.length);

      return name.startsWith('test-') ? `./src/${name}/index.ts` : `./src/entries/${name}/index.ts`;
    },
    probeFile: (directory: string, path: string) => Bun.file(join(root, directory, path)).exists(),
  };
}

test.each([
  ['libs/db', ['./database', './migration']],
  ['libs/egress', ['./address', './credential', './test-utils']],
  [
    'libs/wire',
    [
      './backup',
      './computer',
      './fetch',
      './gateway',
      './guest',
      './render',
      './text',
      './test-utils',
    ],
  ],
  ['modules/connections', ['./connector', './runtime', './test-build', './test-utils']],
  [
    'modules/connectors',
    [
      './code',
      './computer',
      './connector',
      './image',
      './search',
      './time',
      './web',
      './test-utils',
    ],
  ],
  ['modules/log', ['./erasure', './pause', './records', './storage', './test-utils']],
  ['modules/policy', ['./action', './budget', './mcp', './place', './rules', './test-utils']],
  [
    'modules/sessions',
    [
      './checker',
      './checker-types',
      './events',
      './memory',
      './records',
      './runner',
      './status',
      './turn',
      './worker',
      './worker-records',
      './test-utils',
    ],
  ],
  ['modules/tasks', ['./inbox', './runner', './runs', './task', './test-utils']],
  [
    'modules/tools',
    [
      './caps',
      './definition',
      './endpoint',
      './names',
      './records',
      './registry',
      './related',
      './run',
      './test-utils',
    ],
  ],
  ['modules/triggers', ['./schedule', './source', './wake', './test-utils']],
])(
  'it exposes %s through its listed subpaths and no ".", each pointing at its entry file',
  async (directory, subpaths) => {
    const ctx = setupTest();

    const exposed = await ctx.readExports(directory);

    const probes = await Promise.all(
      subpaths.map(async (subpath) => ({
        subpath,
        target: exposed[subpath],
        found: await ctx.probeFile(directory, exposed[subpath] ?? ''),
      })),
    );

    const misplaced = probes.filter((probe) => probe.target !== ctx.entryPath(probe.subpath));

    expect(Object.keys(exposed)).not.toContain('.');
    expect(Object.keys(exposed)).toIncludeAllMembers(subpaths);
    expect(misplaced).toStrictEqual([]);
    expect(probes.filter((probe) => !probe.found)).toStrictEqual([]);
  },
);

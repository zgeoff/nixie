import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readSplitExports } from './read-split-exports';

function setupTest() {
  return { rootDir: join(import.meta.dir, '..', '..', '..', '..') };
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
  ['modules/policy', ['./action', './budget', './place', './rules', './test-utils']],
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

    const exposed = await readSplitExports(ctx.rootDir, directory, subpaths);

    expect(exposed.exportKeys).not.toContain('.');
    expect(exposed.missingSubpaths).toStrictEqual([]);
    expect(exposed.misplaced).toStrictEqual([]);
    expect(exposed.unfound).toStrictEqual([]);
  },
);

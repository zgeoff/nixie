import { expect, test } from 'bun:test';
import { collectRecipeFailures } from './collect-recipe-failures.ts';
import type { RecipeObservations } from './types.ts';

function setupTest() {
  const operations = ['devices.list', 'kernel.activity', 'rules.list'];

  const passing: RecipeObservations = {
    steps: { install: { exitCode: 0, output: 'installed /data/nixie.db\n' } },
    served: { url: 'http://localhost:8080', page: '<div id="root"></div>', operations },
    second: { exitCode: 1, output: '{"event":"nixie.start_refused"}\n' },
    hasShipped: true,
    heldPasswords: [],
    keptOperations: operations,
    endedSession: 401,
    fetchedCopies: '',
  };

  return { passing };
}

test('it finds nothing wrong with a recipe that met every expectation', () => {
  expect(collectRecipeFailures(setupTest().passing)).toStrictEqual([]);
});

test.each<[string, Partial<RecipeObservations>, string]>([
  [
    'fails a step',
    { steps: { install: { exitCode: 1, output: 'refused exists' } } },
    'install exited 1: refused exists',
  ],
  [
    'lets a second nixie onto the data',
    { second: { exitCode: 0, output: 'running' } },
    'a second nixie on the same data was not refused: running',
  ],
  ['ships no backup', { hasShipped: false }, 'no backup reached the storage'],
  [
    'gives nixie a password of the storage',
    { heldPasswords: ['spade'] },
    "nixie's container holds a password of the backup's storage",
  ],
  ['signs out on a restart', { keptOperations: 401 }, 'a restart signed the device out'],
  [
    'keeps a session over a restore',
    { endedSession: ['devices.list'] },
    'the restore left a session of before it signed in',
  ],
  [
    'keeps the fetched backup',
    { fetchedCopies: 'newest' },
    'a fetched backup stayed after it was deleted: newest',
  ],
])('it names a recipe that %s', (_name, change, failure) => {
  expect(collectRecipeFailures({ ...setupTest().passing, ...change })).toStrictEqual([failure]);
});

test('it names a recipe that refuses a device with a code', () => {
  const passing = setupTest().passing;
  const served = { ...passing.served, operations: 401 };

  expect(collectRecipeFailures({ ...passing, served, keptOperations: 401 })).toStrictEqual([
    'a signed-in device got 401, not its operations',
  ]);
});

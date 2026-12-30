import { expect, test } from 'bun:test';
import { collectRecipeFailures } from './collect-recipe-failures.ts';
import type { RecipeObservations } from './types.ts';

function setupTest() {
  const operations = [
    'devices.list',
    'kernel.activity',
    'rules.list',
    'conversation.list',
    'conversation.create-thread',
    'conversation.read-thread',
    'conversation.send',
    'conversation.read',
  ];

  const passing: RecipeObservations = {
    steps: { install: { exitCode: 0, output: 'installed /data/nixie.db\n' } },
    served: { pageFailures: [], operations },
    second: {
      exitCode: 1,
      output:
        'Container nixie-run Starting\n{"time":"0","event":"nixie.start_refused","reason":"already-running"}\n',
    },
    keptOperations: operations,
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
  ['signs out on a restart', { keptOperations: 401 }, 'a restart signed the device out'],
])('it names a recipe that %s', (_name, change, failure) => {
  expect(collectRecipeFailures({ ...setupTest().passing, ...change })).toStrictEqual([failure]);
});

test.each([
  [1, '{"time":"0","event":"nixie.start_refused","reason":"port"}\n'],
  [1, '{"time":"0","event":"nixie.start_refused","reason":"missing-root"}\n'],
  [1, 'diagnostic text mentions nixie.start_refused and already-running\n'],
  [
    1,
    '{"time":"0","event":"nixie.start_refused"}\n{"time":"0","event":"other","reason":"already-running"}\n',
  ],
  [0, '{"time":"0","event":"nixie.start_refused","reason":"already-running"}\n'],
  [2, '{"time":"0","event":"nixie.start_refused","reason":"already-running"}\n'],
  [null, '{"time":"0","event":"nixie.start_refused","reason":"already-running"}\n'],
] as const)('it fails a second start that exits %s with %j', (exitCode, output) => {
  const ctx = setupTest();
  const failures = collectRecipeFailures({ ...ctx.passing, second: { exitCode, output } });

  expect(failures).toStrictEqual([`a second nixie on the same data was not refused: ${output}`]);
});

test('it names a recipe that refuses a device with a code', () => {
  const passing = setupTest().passing;
  const served = { ...passing.served, operations: 401 };

  expect(collectRecipeFailures({ ...passing, served, keptOperations: 401 })).toStrictEqual([
    'a signed-in device got 401, not its operations',
  ]);
});

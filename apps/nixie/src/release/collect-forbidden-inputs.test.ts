import { expect, test } from 'bun:test';
import { collectForbiddenInputs } from './collect-forbidden-inputs.ts';

test.each([
  ['a test helper', 'adapters/store-sqlite/src/test-utils/open-busy-reader.ts'],
  ['the entry of the test build', 'apps/nixie/src/test-utils/recover/run-fault-nixie.ts'],
  ['a test file', 'modules/core/src/types.test.ts'],
  ['a testing package', 'testing/distribution/src/index.ts'],
  ['a testing package from another folder', '../../testing/distribution/src/index.ts'],
  ["the preview's program", 'preview/run-preview.ts'],
  ["the preview's program from another folder", '../../preview/run-preview.ts'],
  ['the program that controls a nixie', 'verify/src/verify/harness/run-control-program.ts'],
  [
    'the program that controls a nixie from another folder',
    '../../verify/src/verify/harness/run-control-program.ts',
  ],
  [
    'the shared test package',
    'node_modules/.bun/@zgeoff+testing@0.5.8/node_modules/@zgeoff/testing/src/index.ts',
  ],
])('it names %s that reached the bundle', (_, input) => {
  expect(collectForbiddenInputs(['apps/nixie/src/main.ts', input])).toStrictEqual([input]);
});

test('it passes production sources and their dependencies', () => {
  expect(
    collectForbiddenInputs([
      'apps/nixie/src/main.ts',
      'modules/events/src/log/erase-event-record.ts',
      'node_modules/.bun/ts-pattern@5.9.2/node_modules/ts-pattern/dist/index.js',
    ]),
  ).toStrictEqual([]);
});

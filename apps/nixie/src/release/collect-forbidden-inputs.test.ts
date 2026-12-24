import { expect, test } from 'bun:test';
import { collectForbiddenInputs } from './collect-forbidden-inputs.ts';

test.each([
  ['a test helper', 'adapters/store-sqlite/src/test-utils/open-busy-reader.ts'],
  ['the entry of the test build', 'apps/nixie/src/test-utils/recover/run-fault-nixie.ts'],
  ['a stop point', 'migration/v1-import/src/test-utils/stop-points/stop-at.ts'],
  ['a test file', 'modules/core/src/types.test.ts'],
  ['a testbed', 'testbeds/reminders/src/start-reminders.ts'],
  ["the preview's sign-in", 'preview/serve-sign-in.ts'],
  ["the preview's sign-in from another folder", '../../preview/serve-sign-in.ts'],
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

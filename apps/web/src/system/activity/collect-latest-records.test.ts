import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { collectLatestRecords } from './collect-latest-records.ts';

test('it keeps one row per action, newest first, with its newest result', () => {
  expect(
    collectLatestRecords([
      buildMockActionRecord({ id: 'action-1', result: 'done' }),
      buildMockActionRecord({ id: 'action-2', result: 'done' }),
      buildMockActionRecord({ id: 'action-1', result: 'asked' }),
    ]),
  ).toStrictEqual([
    buildMockActionRecord({ id: 'action-1', result: 'done' }),
    buildMockActionRecord({ id: 'action-2', result: 'done' }),
  ]);
});

import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { collectRunningRecords } from './collect-running-records.ts';

test('it keeps the open actions that run and that the list does not hold', () => {
  const running = buildMockActionRecord({ id: 'action-3', result: 'preparing' });

  const collected = collectRunningRecords(
    [
      running,
      buildMockActionRecord({ id: 'action-2', result: 'asked' }),
      buildMockActionRecord({ id: 'action-1', result: 'preparing' }),
    ],
    [buildMockActionRecord({ id: 'action-1', result: 'done' })],
  );

  expect(collected).toStrictEqual([running]);
});

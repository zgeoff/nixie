import { expect, test } from 'bun:test';
import { buildMarket } from '@heynixie/kernel/test-utils';
import { listTestTaskTools } from './list-test-task-tools.ts';

test('it lists the tools of the column that a task is given by name, and no trigger', () => {
  const tools = listTestTaskTools(['yard.plant', 'time.at', 'threads.wait'], buildMarket());

  expect(tools).toStrictEqual([
    { name: 'yard_plant', operation: 'yard.plant', broughtBy: null, canRun: true },
    { name: 'triggers_set', operation: 'threads.wait', broughtBy: null, canRun: true },
  ]);
});

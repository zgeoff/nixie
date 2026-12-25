import { expect, test } from 'bun:test';
import { buildMockRun } from './build-mock-run.ts';

test('it builds a run that ended, with what the test changes', () => {
  expect(buildMockRun({ runID: 'run-7', outcome: 'failed' })).toStrictEqual({
    ...buildMockRun(),
    runID: 'run-7',
    outcome: 'failed',
  });
});

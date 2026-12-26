import { expect, test } from 'bun:test';
import { pickRunAt } from './pick-run-at.ts';
import { buildMockRun } from './test-utils/build-mock-run.ts';

test.each([
  ['before every run', 50, null],
  ['as a run opened', 100, 'run-1'],
  ['as a run ended', 200, 'run-1'],
  ['between two runs', 250, null],
  ['after a run that has not ended opened', 900, 'run-2'],
])('it picks the run that was open %s', (_title, atMs, runID) => {
  const runs = [
    buildMockRun({ runID: 'run-2', openedAtMs: 300, endedAtMs: null }),
    buildMockRun({ runID: 'run-1', openedAtMs: 100, endedAtMs: 200 }),
  ];

  expect(pickRunAt(runs, atMs)?.runID ?? null).toBe(runID);
});

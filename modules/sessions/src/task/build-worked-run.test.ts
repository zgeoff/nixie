import { expect, test } from 'bun:test';
import type { StepResult } from '@heynixie/tasks/task';
import type { ReachedLimit } from './build-reached-limit';
import { buildWorkedRun } from './build-worked-run';

test.each<[string, StepResult['run'], ReachedLimit | null, NonNullable<StepResult['run']>]>([
  ['a step that set no run and spent under its dollars', undefined, null, { activity: 'worked' }],
  [
    'a step that reached its request limit and spent under its dollars',
    { activity: 'worked', limit: { meter: 'turns', used: 100, limit: 100 } },
    null,
    { activity: 'worked', limit: { meter: 'turns', used: 100, limit: 100 } },
  ],
  [
    'a step that reached its request limit and its dollar limit',
    { activity: 'worked', limit: { meter: 'turns', used: 100, limit: 100 } },
    { meter: 'dollars', used: 2.5, limit: 2 },
    { activity: 'worked', limit: { meter: 'dollars', used: 2.5, limit: 2 } },
  ],
  [
    'a step that set no run and reached its dollar limit',
    undefined,
    { meter: 'dollars', used: 2.5, limit: 2 },
    { activity: 'worked', limit: { meter: 'dollars', used: 2.5, limit: 2 } },
  ],
])('it builds the run of %s', (_title, run, dollars, expected) => {
  expect(buildWorkedRun(run, dollars)).toStrictEqual(expected);
});

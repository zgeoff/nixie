import { expect, test } from 'bun:test';
import { describeWrongTargets } from './describe-wrong-targets.ts';

test('it finds nothing wrong with machines that name their targets', () => {
  expect(describeWrongTargets(['studio/default', 'studio/bench/left'])).toBeNull();
});

test('it names each machine that has no daemon or no target', () => {
  expect(describeWrongTargets(['studio', 'attic/default', 'attic/', '/default'])).toBe(
    'Write each machine as daemon/target, such as studio/default. These have another form: studio, attic/, /default.',
  );
});

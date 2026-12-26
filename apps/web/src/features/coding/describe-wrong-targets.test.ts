import { expect, test } from 'bun:test';
import { describeWrongTargets } from './describe-wrong-targets.ts';

test('it finds nothing wrong with machines that name their targets', () => {
  expect(
    describeWrongTargets(['studio/default', 'studio/bench/left', `s-1${'a'.repeat(28)}/default`]),
  ).toBeNull();
});

test('it names each machine that has no daemon or no target', () => {
  expect(describeWrongTargets(['studio', 'attic/default', 'attic/', '/default'])).toBe(
    'Write each machine as daemon/target, such as studio/default. These have another form: studio, attic/, /default.',
  );
});

test.each(['bad name', 'Studio', '1studio', 'bad_name', 'a'.repeat(32)])(
  'it refuses the daemon %s outside the registry naming rules',
  (daemon) => {
    expect(describeWrongTargets([`${daemon}/default`])).toContain(`${daemon}/default`);
  },
);

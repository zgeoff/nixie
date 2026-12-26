import { expect, test } from 'bun:test';
import { toBroughtReach } from '@heynixie/kernel';
import { collectFeatureNames } from './collect-feature-names.ts';

test('it names the whole feature of each operation, so a longer name never reads as a shorter one', () => {
  expect(collectFeatureNames(['memory-extra.read', 'tasksets.list', 'skills.read'])).toStrictEqual([
    'memory-extra',
    'tasksets',
    'skills',
  ]);
});

test('it names no feature for a reach of all that a feature brings', () => {
  expect(collectFeatureNames(['skills.read', toBroughtReach('mcp')])).toStrictEqual(['skills']);
});

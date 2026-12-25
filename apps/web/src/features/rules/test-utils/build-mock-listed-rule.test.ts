import { expect, test } from 'bun:test';
import { buildMockListedRule } from './build-mock-listed-rule.ts';

test('it builds a rule in force', () => {
  expect(buildMockListedRule()).toMatchObject({ rule: 'rul_4k2p', state: 'active', version: 3 });
});

test('it takes the fields a test sets over its defaults', () => {
  expect(buildMockListedRule({ rule: 'rul_9m3x', state: 'retired' })).toMatchObject({
    rule: 'rul_9m3x',
    state: 'retired',
    version: 3,
  });
});

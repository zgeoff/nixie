import { expect, test } from 'bun:test';
import { collectRules } from './collect-rules.ts';

test('it collects each rule by operation name and skips an operation left undefined', () => {
  const rules = { 'garden.sow': () => ({ kind: 'allow' }), 'garden.count': undefined };

  expect(collectRules(rules)).toStrictEqual({
    kind: 'collected',
    rules: new Map([['garden.sow', rules['garden.sow']]]),
  });
});

test('it refuses a rule that is not a function', () => {
  expect(collectRules({ 'garden.sow': 'allow' })).toStrictEqual({
    kind: 'refused',
    issue: 'make the policy rule for garden.sow a function',
  });
});

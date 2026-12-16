import { expect, test } from 'bun:test';
import { collectRules } from './collect-rules.ts';

test('it collects the rule of each operation and skips an operation left undefined', () => {
  const rules = { 'garden.sow': () => ({ kind: 'allow' }), 'garden.count': undefined };

  expect(collectRules(rules, ['garden.sow', 'garden.count'])).toStrictEqual({
    kind: 'collected',
    rules: new Map([['garden.sow', rules['garden.sow']]]),
  });
});

test('it collects a rule that the policy object inherits, such as a class method', () => {
  const inherited = { 'garden.sow': () => ({ kind: 'allow' }) };
  const policy = {};

  Reflect.setPrototypeOf(policy, inherited);

  expect(collectRules(policy, ['garden.sow'])).toStrictEqual({
    kind: 'collected',
    rules: new Map([['garden.sow', inherited['garden.sow']]]),
  });
});

test('it refuses a rule that is not a function', () => {
  expect(collectRules({ 'garden.sow': 'allow' }, ['garden.sow'])).toStrictEqual({
    kind: 'refused',
    issue: 'make the policy rule for garden.sow a function',
  });
});

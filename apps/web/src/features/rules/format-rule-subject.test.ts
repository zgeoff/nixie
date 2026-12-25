import { expect, test } from 'bun:test';
import { formatRuleSubject } from './format-rule-subject.ts';
import { buildMockListedRule } from './test-utils/build-mock-listed-rule.ts';

test('it names a credited rule by its name', () => {
  const rules = [
    buildMockListedRule({ item: 'item-1', body: { name: 'water the ferns', ruling: 'allow' } }),
  ];

  expect(formatRuleSubject(rules, 'item-1')).toBe('the rule “water the ferns”');
});

test('it names a rule that would not open by its short ID', () => {
  const rules = [buildMockListedRule({ rule: 'u9k2p', item: 'item-1', body: null })];

  expect(formatRuleSubject(rules, 'item-1')).toBe('the rule u9k2p');
});

test('it says a rule is gone when no listed rule has the item', () => {
  expect(formatRuleSubject([], 'item-1')).toBe('a rule nixie no longer has');
});

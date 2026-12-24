import { expect, test } from 'bun:test';
import { formatRuleSubject } from './format-rule-subject.ts';

test('it names a credited rule by its name', () => {
  const rules = [
    {
      rule: 'u9k2p',
      item: 'item-1',
      version: 2,
      state: 'active' as const,
      atMs: 1_800_000_000_000,
      body: { name: 'water the ferns', ruling: 'allow' as const },
      issues: [],
      words: null,
      lastDecidedAtMs: null,
      mandateID: null,
    },
  ];

  expect(formatRuleSubject(rules, 'item-1')).toBe('the rule “water the ferns”');
});

test('it names a rule that would not open by its short ID', () => {
  const rules = [
    {
      rule: 'u9k2p',
      item: 'item-1',
      version: 2,
      state: 'retired' as const,
      atMs: 1_800_000_000_000,
      body: null,
      issues: ['the stored rule is damaged'],
      words: null,
      lastDecidedAtMs: null,
      mandateID: null,
    },
  ];

  expect(formatRuleSubject(rules, 'item-1')).toBe('the rule u9k2p');
});

test('it says a rule is gone when no listed rule has the item', () => {
  expect(formatRuleSubject([], 'item-1')).toBe('a rule nixie no longer has');
});

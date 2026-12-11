import { expect, test } from 'bun:test';
import { buildRuleEntry } from '../test-utils/build-rule-entry';
import type { Rule } from '../types';
import { findBlockingRule, isPlaceDenyRule } from './find-blocking-rule';

function setupTest() {
  return { at: Date.parse('2026-12-01T10:00:00Z') };
}

test('#findBlockingRule finds a deny rule with only destinations that covers the host of a URL', () => {
  const ctx = setupTest();

  const rules = [
    buildRuleEntry('block-evil', { outcome: 'deny', destinations: ['*.evil.example'] }),
  ];

  expect(findBlockingRule(rules, 'https://cdn.evil.example/page?q=1', ctx.at)).toBe('block-evil');
});

test('#findBlockingRule names the first rule by ID when two cover the host', () => {
  const ctx = setupTest();

  const rules = [
    buildRuleEntry('b-block', { outcome: 'deny', destinations: ['evil.example'] }),
    buildRuleEntry('a-block', { outcome: 'deny', destinations: ['evil.example'] }),
  ];

  expect(findBlockingRule(rules, 'https://evil.example/', ctx.at)).toBe('a-block');
});

test.each<[string, Omit<Rule, 'id'>]>([
  ['an allow rule', { outcome: 'allow', destinations: ['evil.example'] }],
  ['an ask rule', { outcome: 'ask', destinations: ['evil.example'] }],
  [
    'a deny rule for one tool',
    { outcome: 'deny', tools: ['mail.send'], destinations: ['evil.example'] },
  ],
  [
    'a deny rule for one effect',
    { outcome: 'deny', effects: ['send'], destinations: ['evil.example'] },
  ],
  [
    'a deny rule with a condition',
    { outcome: 'deny', cel: 'true', note: 'Always.', destinations: ['evil.example'] },
  ],
  [
    'a deny rule that has expired',
    { outcome: 'deny', expires: '2026-01-01T00:00:00Z', destinations: ['evil.example'] },
  ],
])('#findBlockingRule never takes %s as a block of the site', (_title, rule) => {
  const ctx = setupTest();
  const found = findBlockingRule([buildRuleEntry('rule-1', rule)], 'https://evil.example/', ctx.at);

  expect(found).toBeNull();
});

test('#findBlockingRule finds nothing for a URL that is no address', () => {
  const ctx = setupTest();
  const rules = [buildRuleEntry('block-evil', { outcome: 'deny', destinations: ['evil.example'] })];

  expect(findBlockingRule(rules, 'not a url', ctx.at)).toBeNull();
});

test('#isPlaceDenyRule holds for a deny rule with destinations and a note only', () => {
  const rule = buildRuleEntry('block-evil', {
    outcome: 'deny',
    destinations: ['evil.example'],
    note: 'Never.',
  });

  expect(isPlaceDenyRule(rule)).toBe(true);
});

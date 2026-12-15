import { expect, test } from 'bun:test';
import type { DestinationFacts } from './is-rule-destination-match';
import { isRuleDestinationMatch } from './is-rule-destination-match';

function setupTest() {
  const none: DestinationFacts = { isKnown: false, isSelf: false, isTask: false };

  return { none };
}

test.each([
  { keyword: '@known', isKnown: true, isSelf: false, isTask: false, expected: true },
  { keyword: '@known', isKnown: false, isSelf: true, isTask: true, expected: false },
  { keyword: '@self', isKnown: false, isSelf: true, isTask: false, expected: true },
  { keyword: '@self', isKnown: true, isSelf: false, isTask: true, expected: false },
  { keyword: '@task', isKnown: false, isSelf: false, isTask: true, expected: true },
  { keyword: '@task', isKnown: true, isSelf: true, isTask: false, expected: false },
] as const)(
  '#isRuleDestinationMatch reads $keyword from the facts of the destination: $expected',
  (row) => {
    const rule = { id: 'allow-sends', outcome: 'allow', destinations: [row.keyword] } as const;
    const facts = { isKnown: row.isKnown, isSelf: row.isSelf, isTask: row.isTask };

    expect(isRuleDestinationMatch(rule, 'sam@example.org', facts)).toBe(row.expected);
  },
);

test.each(['allow', 'ask', 'deny'] as const)(
  '#isRuleDestinationMatch lets a keyword in a %s rule cover only what its facts name',
  (outcome) => {
    const rule = { id: 'rule-1', outcome, destinations: ['@known'] };
    const ctx = setupTest();

    expect([
      isRuleDestinationMatch(rule, 'sam@example.org', { ...ctx.none, isKnown: true }),
      isRuleDestinationMatch(rule, 'sam@example.org'),
    ]).toStrictEqual([true, false]);
  },
);

test('#isRuleDestinationMatch matches a deny pattern against a URL by its host, as a place', () => {
  const rule = { id: 'block-evil', outcome: 'deny', destinations: ['evil.example'] } as const;

  expect(isRuleDestinationMatch(rule, 'https://www.Evil.example:8443/x')).toBe(true);
});

test('#isRuleDestinationMatch leaves an allow pattern to the text matcher of today', () => {
  const rule = { id: 'allow-evil', outcome: 'allow', destinations: ['evil.example'] } as const;

  expect([
    isRuleDestinationMatch(rule, 'https://www.Evil.example:8443/x'),
    isRuleDestinationMatch(rule, 'evil.example'),
  ]).toStrictEqual([false, true]);
});

test('#isRuleDestinationMatch covers an email address with a bare wildcard in an allow rule', () => {
  const rule = { id: 'allow-all', outcome: 'allow', destinations: ['*'] } as const;

  expect(isRuleDestinationMatch(rule, 'sam@example.org')).toBe(true);
});

test('#isRuleDestinationMatch reads a blocked place rule only as a place', () => {
  const rule = {
    id: 'place-blocked',
    outcome: 'deny',
    destinations: ['*.example.org', '*@acme.example'],
  } as const;

  expect([
    isRuleDestinationMatch(rule, 'https://api.example.org/a'),
    isRuleDestinationMatch(rule, 'https://example.org/a'),
    isRuleDestinationMatch(rule, 'boss@acme.example'),
    isRuleDestinationMatch(rule, 'boss@elsewhere.example'),
  ]).toStrictEqual([true, true, true, false]);
});

test('#isRuleDestinationMatch reads the allow rule of an older release, place-act, as text like any allow rule', () => {
  const rule = {
    id: 'place-act',
    outcome: 'allow',
    destinations: ['library.example.org'],
  } as const;

  expect([
    isRuleDestinationMatch(rule, 'library.example.org'),
    isRuleDestinationMatch(rule, 'other.example.org'),
  ]).toStrictEqual([true, false]);
});

test('#isRuleDestinationMatch matches nothing for a pattern that no keyword or place names', () => {
  const rule = { id: 'ask-x', outcome: 'ask', destinations: ['@nobody'] } as const;
  const ctx = setupTest();

  expect(isRuleDestinationMatch(rule, 'sam@example.org', { ...ctx.none, isKnown: true })).toBe(
    false,
  );
});

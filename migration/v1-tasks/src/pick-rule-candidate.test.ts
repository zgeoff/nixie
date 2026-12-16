import { expect, test } from 'bun:test';
import { pickRuleCandidate } from './pick-rule-candidate';
import { buildMockRuleNames } from './test-utils/build-mock-rule-names';
import { buildMockV1RuleSource } from './test-utils/build-mock-v1-rule-source';

test('it refuses rules in force when no candidate was asked for, and names the flag that asks', () => {
  const source = buildMockV1RuleSource([{ id: 'clock', outcome: 'allow', tools: ['time.now'] }]);

  expect(pickRuleCandidate(source, new Map(), null)).toStrictEqual({
    refusals: [{ code: 'rules-in-force', detail: expect.stringContaining('--rules-out') }],
    candidate: { text: null, carried: [], leftOut: [] },
    excluded: [],
  });
});

test('it asks for nothing when v1 holds no rule in force', () => {
  expect(pickRuleCandidate(buildMockV1RuleSource(), new Map(), null)).toStrictEqual({
    refusals: [],
    candidate: { text: null, carried: [], leftOut: [] },
    excluded: [],
  });
});

test('it refuses a candidate the rules reader refuses, with its reasons', () => {
  const source = buildMockV1RuleSource([{ id: 'clock', outcome: 'allow', tools: ['time.now'] }]);

  const picked = pickRuleCandidate(source, new Map(), {
    ...buildMockRuleNames(),
    parseRules: () => ({ problems: ['clock: a synthetic problem'], warnings: [] }),
    keep: () => {
      // the caller's write, which this unit never calls
    },
  });

  expect(picked).toMatchObject({
    refusals: [
      { code: 'rules-unreadable', detail: expect.stringContaining('a synthetic problem') },
    ],
    candidate: { text: null },
  });
});

test("it lists the reader's warning on a rule as a line to check", () => {
  const source = buildMockV1RuleSource([
    { id: 'clock', outcome: 'allow', tools: ['time.now'], sources: ['@owner'] },
  ]);

  const picked = pickRuleCandidate(source, new Map(), {
    ...buildMockRuleNames(),
    parseRules: () => ({
      problems: [],
      warnings: [{ ruleID: 'clock', message: 'a synthetic warning' }],
    }),
    keep: () => {
      // the caller's write, which this unit never calls
    },
  });

  expect(picked).toMatchObject({
    refusals: [],
    candidate: {
      text: expect.stringContaining('# check: a synthetic warning\nclock:'),
      carried: [{ id: 'clock', attention: ['a synthetic warning'] }],
      leftOut: [],
    },
  });
});

import { expect, test } from 'bun:test';
import type { RuleOffer } from './find-rule-offer.ts';
import { findRuleOffer } from './find-rule-offer.ts';

test.each<[string, unknown, RuleOffer | null]>([
  [
    'a rule to allow',
    { always: { name: 'always garden.prune', ruling: 'allow' } },
    { name: 'always garden.prune', ruling: 'allow' },
  ],
  ['no detail', undefined, null],
  ['a detail of another kind', { needs: 'presence' }, null],
  ['a rule to deny', { always: { name: 'never garden.prune', ruling: 'deny' } }, null],
])('it finds the rule to save in a ruling with %s', (_name, detail, expected) => {
  const reason = {
    kind: 'ruling' as const,
    sendID: null,
    reason: { text: 'no rule', credits: [], ...(detail === undefined ? {} : { detail }) },
  };

  expect(findRuleOffer(reason)).toStrictEqual(expected);
});

test('it offers no rule for a send nixie lost track of', () => {
  expect(findRuleOffer({ kind: 'unknown-send', sendID: 'send-1', attempts: 2 })).toBeNull();
});

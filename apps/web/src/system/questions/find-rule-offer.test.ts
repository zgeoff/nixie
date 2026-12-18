import { expect, test } from 'bun:test';
import { findRuleOffer } from './find-rule-offer.ts';

test.each([
  ['a rule', { always: { name: 'always garden.prune', ruling: 'allow' } }, 'always garden.prune'],
  ['no detail', undefined, undefined],
  ['a detail of another kind', { needs: 'presence' }, undefined],
] as const)('it finds the rule in a ruling with %s', (_name, detail, expected) => {
  const reason = {
    kind: 'ruling' as const,
    sendID: null,
    reason: { text: 'no rule', credits: [], ...(detail === undefined ? {} : { detail }) },
  };

  expect(findRuleOffer(reason)?.name).toBe(expected);
});

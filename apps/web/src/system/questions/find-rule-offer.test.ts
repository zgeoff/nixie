import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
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
  const question = buildMockQuestion({
    reason: {
      kind: 'ruling',
      sendID: null,
      reason: { text: 'no rule', credits: [], ...(detail === undefined ? {} : { detail }) },
    },
  });

  expect(findRuleOffer(question, [])).toStrictEqual(expected);
});

test('it offers no rule once the user edited the card', () => {
  const question = buildMockQuestion({
    reason: {
      kind: 'ruling',
      sendID: null,
      reason: {
        text: 'no rule',
        credits: [],
        detail: { always: { name: 'always garden.water', ruling: 'allow' } },
      },
    },
  });

  expect(findRuleOffer(question, [{ path: ['bed'], value: 'Beans' }])).toBeNull();
});

test('it offers no rule for a send nixie lost track of', () => {
  const question = buildMockQuestion({
    reason: { kind: 'unknown-send', sendID: 'send-1', attempts: 2 },
    choices: [
      { choice: 'retry', label: 'Try again' },
      { choice: 'drop', label: 'Drop' },
    ],
  });

  expect(findRuleOffer(question, [])).toBeNull();
});

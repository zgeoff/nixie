import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { collectFailedConditions } from './collect-failed-conditions.ts';

test.each([
  ['no detail', undefined, []],
  ['a detail with no failed condition', { held: { by: 'no-rule' } }, []],
  [
    'each failed condition',
    {
      conditionErrors: [
        { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
        { rule: 'dusk', ruling: 'ask', code: 'not_bool' },
      ],
    },
    [
      { rule: 'spring', code: 'no_such_key' },
      { rule: 'dusk', code: 'not_bool' },
    ],
  ],
  [
    'only entries that name the rule and the error',
    { conditionErrors: [{ rule: 'spring' }, 'dusk'] },
    [],
  ],
])('it collects %s', (_title, detail, expected) => {
  const question = buildMockQuestion({
    reason: {
      kind: 'ruling',
      reason: {
        text: 'nixie asks first',
        credits: [],
        ...(detail === undefined ? {} : { detail }),
      },
      sendID: null,
    },
  });

  expect(collectFailedConditions(question)).toStrictEqual(expected);
});

test('it collects nothing for a send nixie lost track of', () => {
  const question = buildMockQuestion({
    reason: { kind: 'unknown-send', sendID: 'send-1', attempts: 2, why: 'no-retry', probes: [] },
  });

  expect(collectFailedConditions(question)).toStrictEqual([]);
});

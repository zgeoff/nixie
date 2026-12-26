import { expect, test } from 'bun:test';
import { checkCondition } from '../condition/check-condition.ts';
import { pickRuling } from '../match/pick-ruling.ts';
import { toConditionInput } from '../policy/to-ruled-action.ts';
import { buildCostliestSearch } from './build-costliest-search.ts';

test('it builds a condition that a rule may hold', () => {
  const body = buildCostliestSearch().rule.body;

  expect(checkCondition({ cel: body?.condition ?? '', note: body?.note })).toMatchObject({
    ok: true,
  });
});

test('it builds the longest condition, so one more character is refused', () => {
  const body = buildCostliestSearch({ extraChars: 1 }).rule.body;

  expect(checkCondition({ cel: body?.condition ?? '', note: body?.note })).toMatchObject({
    ok: false,
    fault: 'condition_too_large',
  });
});

test('it builds the longest text, so one more unit is refused before the search', () => {
  const costliest = buildCostliestSearch({ extraUnits: 1 });
  const condition = toConditionInput(costliest.action);

  expect(
    pickRuling([costliest.rule], costliest.action, () => ({ condition })).conditionErrors,
  ).toStrictEqual([{ rule: 'ferns', ruling: 'allow', code: 'input_too_large' }]);
});

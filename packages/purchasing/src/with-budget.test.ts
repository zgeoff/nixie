import { expect, test } from 'bun:test';
import { pickBudgetDecision } from './with-budget.ts';

test.each([
  { usedUnits: 90, amountUnits: 10, decision: 'allow' },
  { usedUnits: 90, amountUnits: 11, decision: 'ask' },
  { usedUnits: 0, amountUnits: 101, decision: 'ask' },
])(
  '#pickBudgetDecision gives $decision for $amountUnits units with $usedUnits of 100 used under an allow policy',
  (row) => {
    expect(
      pickBudgetDecision({
        base: { decision: 'allow', reason: 'policy' },
        amountUnits: row.amountUnits,
        usedUnits: row.usedUnits,
        limitUnits: 100,
      }).decision,
    ).toBe(row.decision);
  },
);

test('#pickBudgetDecision keeps a deny from the policy within the budget', () => {
  expect(
    pickBudgetDecision({
      base: { decision: 'deny', reason: 'policy' },
      amountUnits: 1,
      usedUnits: 0,
      limitUnits: 100,
    }),
  ).toStrictEqual({ decision: 'deny', reason: 'policy' });
});

test('#pickBudgetDecision leaves input with no amount to the policy, which dispatch then rejects', () => {
  expect(
    pickBudgetDecision({
      base: { decision: 'allow', reason: 'policy' },
      amountUnits: undefined,
      usedUnits: 99,
      limitUnits: 100,
    }),
  ).toStrictEqual({ decision: 'allow', reason: 'policy' });
});

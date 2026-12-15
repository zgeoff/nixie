import type { Policy } from '@heynixie/core';
import { z } from 'zod';
import type { Budget, Verdict } from './types.ts';

const buyAmount = z.object({ amount: z.number() });

export function withBudget(policy: Policy, budget: Budget): Policy {
  return (attempt) => {
    const base = policy(attempt);

    if (attempt.operation !== 'purchasing.buy') {
      return base;
    }

    const parsed = buyAmount.safeParse(attempt.input);

    return pickBudgetDecision({
      base: typeof base === 'string' ? { decision: base, reason: 'policy' } : base,
      amountUnits: parsed.success ? parsed.data.amount : undefined,
      usedUnits: budget.usedUnits(),
      limitUnits: budget.limitUnits,
    });
  };
}

export interface BudgetFacts {
  base: Verdict;
  amountUnits: number | undefined;
  usedUnits: number;
  limitUnits: number;
}

export function pickBudgetDecision(facts: BudgetFacts): Verdict {
  if (facts.base.decision === 'deny' || facts.amountUnits === undefined) {
    return facts.base;
  }

  if (facts.usedUnits + facts.amountUnits <= facts.limitUnits) {
    return facts.base;
  }

  return {
    decision: 'ask',
    reason: `over budget: ${facts.usedUnits} used + ${facts.amountUnits} requested > ${facts.limitUnits} limit`,
  };
}

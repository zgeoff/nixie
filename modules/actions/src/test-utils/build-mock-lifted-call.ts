import { buildActionHash } from '@heynixie/policy/action';
import type { AllowedCall } from '../types';

// A purchase that a rule's lift allowed, charged to the budget `groceries`. The call record is the
// first record of the log, which every test log holds. The call carries the hash the tool runner
// builds, which an approval of its budget ask rebuilds from the proposal.
export function buildMockLiftedCall(step: AllowedCall['step'], amountMicros: number): AllowedCall {
  const tool = 'test.buy';
  const input = { amount: amountMicros / 1_000_000 };

  return {
    step,
    tool,
    actionHash: buildActionHash({ tool, input, destinations: [], deadlineAt: null }),
    arguments: input,
    decision: {
      outcome: 'allow',
      stage: 4,
      rule: { id: 'weekly-shop', revision: 1 },
      lift: { ruleID: 'weekly-shop', budgetID: 'groceries', amountMicros },
    },
    effects: ['spend'],
    callSequence: 1,
  };
}

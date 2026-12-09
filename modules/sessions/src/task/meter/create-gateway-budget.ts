import type { CallBudget } from '../create-call-budget';

// The gateway's limit stops the turn, so the budget prices no call and never aborts.
export function createGatewayBudget(): CallBudget {
  const never = new AbortController();

  return {
    onCall: () => Promise.resolve(),
    signal: never.signal,
    getSpentDollars: () => 0,
  };
}

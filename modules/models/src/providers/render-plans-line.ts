import type { ProviderState } from '../types.ts';

export interface PlanStanding {
  readonly name: string;
  readonly state: ProviderState;
}

// How each plan that the user connected stands, in words.
export function renderPlansLine(plans: readonly PlanStanding[]): string {
  if (plans.length === 0) {
    return 'No plan is signed in.';
  }

  return plans
    .map(
      (plan) =>
        `${plan.name}: ${plan.state === 'connected' ? 'signed in' : 'needs a new sign-in'}.`,
    )
    .join(' ');
}

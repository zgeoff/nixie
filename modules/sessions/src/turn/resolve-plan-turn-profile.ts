import type { HarnessProfile } from '@heynixie/models';
import { planLogin } from '@heynixie/models';
import type { TurnProfile } from '@heynixie/wire/guest';
import type { TurnStop } from '../types';
import { pickPlanLogin } from './pick-plan-login';
import { PlanLoginError } from './plan-login-error';

export interface PlanTurnProfileInput {
  readonly turnProfile: TurnProfile;
  readonly profile: HarnessProfile;
  readonly spend: Pick<TurnStop, 'planLogins'> | undefined;
}

// A turn profile on a plan profile, with the account and the plan of the gateway's login. The step
// reads the answer the spend module holds, and never calls the gateway. A profile that is not a plan
// profile passes through unchanged. It throws when the login is not usable, so no turn starts.
export function resolvePlanTurnProfile(input: PlanTurnProfileInput): TurnProfile {
  if (!planLogin.isProfile(input.profile) || !planLogin.isTurnProfile(input.turnProfile)) {
    return input.turnProfile;
  }

  const pick =
    input.spend === undefined
      ? ({ kind: 'failed', problem: 'the server has no spendStop section' } as const)
      : pickPlanLogin(input.spend.planLogins.read(), input.profile.id);

  if (pick.kind === 'failed') {
    throw new PlanLoginError(input.profile.id, pick.problem);
  }

  return planLogin.toTurnProfile(input.turnProfile, pick);
}

import type { TurnProfile } from '@heynixie/wire/guest';
import type { HarnessProfile } from '../types';

export const planLogin = {
  // the reason of a step that waits for its owner to sign the plan in
  reason: 'model_auth.chatgpt_login',

  // what the owner reads of a plan whose login is not usable
  cause: 'ChatGPT login needed: the operator runs model-gateway chatgpt-login',
  isProfile,
  toTurnProfile,
  isTurnProfile,
  formatProblem,
};

// Whether the profile bills a ChatGPT plan, whose requests go to the model gateway's plan route of
// the profile's ID.
function isProfile(profile: HarnessProfile): boolean {
  return profile.planLogin && profile.api === 'openai-responses';
}

interface PlanLogin {
  readonly accountID: string;
  readonly planType: string;
}

// The turn profile with the account and the plan of the login that the gateway holds. A turn
// profile of a harness with no plan login passes through unchanged.
function toTurnProfile(turnProfile: TurnProfile, login: PlanLogin): TurnProfile {
  return turnProfile.credential.kind === 'chatgpt_plan'
    ? {
        ...turnProfile,
        credential: { kind: 'chatgpt_plan', accountID: login.accountID, planType: login.planType },
      }
    : turnProfile;
}

// Whether the turn profile is one that a plan login completes
function isTurnProfile(turnProfile: TurnProfile): boolean {
  return turnProfile.credential.kind === 'chatgpt_plan';
}

function formatProblem(profileID: string, problem: string): string {
  return `the turn failed: the plan profile ${profileID} has no usable ChatGPT login: ${problem}. The operator runs model-gateway chatgpt-login for it.`;
}

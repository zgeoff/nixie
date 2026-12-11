import type { TurnProfile } from '@heynixie/wire/guest';
import { match } from 'ts-pattern';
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
  return match(profile)
    .with({ harness: 'codex' }, (codex) => codex.chatgptLogin)
    .with({ harness: 'loop' }, (loop) => loop.planLogin && loop.api === 'openai-responses')
    .with({ harness: 'agent-sdk' }, () => false)
    .exhaustive();
}

interface PlanLogin {
  readonly accountID: string;
  readonly planType: string;
}

// The turn profile with the account and the plan of the login that the gateway holds. A turn
// profile of a harness with no plan login passes through unchanged.
function toTurnProfile(turnProfile: TurnProfile, login: PlanLogin): TurnProfile {
  return match(turnProfile)
    .returnType<TurnProfile>()
    .with({ harness: 'codex' }, (codex) => ({ ...codex, chatgptLogin: login }))
    .with({ harness: 'loop' }, (loop) =>
      loop.credential.kind === 'chatgpt_plan'
        ? {
            ...loop,
            credential: {
              kind: 'chatgpt_plan',
              accountID: login.accountID,
              planType: login.planType,
            },
          }
        : loop,
    )
    .with({ harness: 'agent-sdk' }, (agent) => agent)
    .exhaustive();
}

// Whether the turn profile is one that a plan login completes
function isTurnProfile(turnProfile: TurnProfile): boolean {
  return match(turnProfile)
    .with({ harness: 'codex' }, () => true)
    .with({ harness: 'loop' }, (loop) => loop.credential.kind === 'chatgpt_plan')
    .with({ harness: 'agent-sdk' }, () => false)
    .exhaustive();
}

function formatProblem(profileID: string, problem: string): string {
  return `the turn failed: the plan profile ${profileID} has no usable ChatGPT login: ${problem}. The operator runs model-gateway chatgpt-login for it.`;
}

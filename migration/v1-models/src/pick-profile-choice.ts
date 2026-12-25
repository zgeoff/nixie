import { pickAddressOwner, pickProviderID } from '@heynixie/model-provider';
import { isRecord } from '@zgeoff/std';

// What one v1 profile chooses, or why v2 can't hold it.
export type ProfileChoice =
  | {
      readonly kind: 'choice';
      readonly provider: string;
      readonly choice: Readonly<Record<string, string>>;
    }
  | { readonly kind: 'none'; readonly detail: string };

// Never repeats a value of the profile's, since a misplaced key could sit in one.
export function pickProfileChoice(profile: unknown): ProfileChoice {
  if (!isRecord(profile)) {
    return { kind: 'none', detail: 'the profile is not a map of settings' };
  }

  const model = profile['model'];
  const effort = profile['effort'];
  const baseURL = profile['base_url'];

  if (typeof model !== 'string' || typeof effort !== 'string' || typeof baseURL !== 'string') {
    return { kind: 'none', detail: 'the profile has no model, effort or base_url' };
  }

  if (URL.parse(baseURL) === null) {
    return { kind: 'none', detail: 'the base_url of the profile is not a URL' };
  }

  const provider = pickProviderID({
    api: profile['api'] === 'anthropic-messages' ? 'anthropic-messages' : 'openai-responses',
    baseURL,
    credential: pickCredential(profile),
  });

  const owner = provider === 'home' ? pickAddressOwner(baseURL) : null;

  if (owner !== null) {
    return {
      kind: 'none',
      detail: `it runs at the address of ${owner}, which doesn't answer its API there: choose a model in the app`,
    };
  }

  if (provider === 'home') {
    return {
      kind: 'none',
      detail:
        'it runs at an address that only the deployment sets: set NIXIE_HOME_MODELS or the NIXIE_MODEL settings to it, and its prices do not come over',
    };
  }

  if (provider === 'chatgpt-plan') {
    return {
      kind: 'none',
      detail: 'it runs on a ChatGPT plan, which you connect in the app: choose its model there',
    };
  }

  const pin = profile['provider_pin'];

  if (pin !== undefined && (provider !== 'openrouter' || typeof pin !== 'string')) {
    return { kind: 'none', detail: 'v2 pins a provider only behind OpenRouter' };
  }

  return {
    kind: 'choice',
    provider,
    choice: {
      provider,
      model,
      effort,
      ...(profile['cache_ttl'] === '1h' ? { cacheFor: 'hour' } : {}),
      ...(typeof pin === 'string' ? { upstream: pin } : {}),
    },
  };
}

// A plan login is the plan of the profile's API; anything else is an API key. The table reads no
// account of the plan.
function pickCredential(profile: Readonly<Record<string, unknown>>) {
  if (profile['plan_login'] !== true) {
    return { kind: 'api_key' } as const;
  }

  return profile['api'] === 'anthropic-messages'
    ? ({ kind: 'claude_plan' } as const)
    : ({ kind: 'chatgpt_plan', accountID: '', planType: '' } as const);
}

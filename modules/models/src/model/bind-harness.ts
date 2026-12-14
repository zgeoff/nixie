import type { GrantSpec } from '@heynixie/sandbox';
import { listModelAPIGlobs } from '@heynixie/wire/gateway';
import type { LoopTurnProfile } from '@heynixie/wire/loop';
import type { LoopProfile } from '../loop/loop-profile';
import type { Harness } from './harness';

export function bindHarness(profile: LoopProfile): Harness {
  return {
    api: profile.api,

    // The guest reads no variable: each adapter holds its stand-in, and the broker sets the real
    // value in the secret header.
    buildGrant: (secret): GrantSpec => ({
      secret: secret.name,
      host: secret.host,
      route: profile.id,
      paths: listModelAPIGlobs(profile.api, new URL(profile.baseURL).pathname),
      ...(secret.reference === undefined
        ? {}
        : { reference: secret.reference, fingerprint: secret.fingerprint }),
      env: {},
    }),

    guest: { package: 'loop', entries: { turn: 'main' } },
    imageKey: 'loop',
    sizeRows: { conversation: 'loop', systemTask: 'loop' },
    providerName: pickProviderName(profile),
    secretHeader:
      profile.api === 'anthropic-messages' &&
      !profile.planLogin &&
      profile.providerPin === undefined
        ? 'x-api-key'
        : 'bearer',
    contextWindow: profile.contextWindow,
    toTurnProfile: (use) => ({
      api: profile.api,
      model: profile.model,
      baseURL: profile.baseURL,
      effort: profile.effort,
      cacheLifetime: use === 'one-off' || profile.cacheTTL === '5m' ? 'short' : 'long',
      credential: pickCredential(profile),
      ...(profile.providerPin === undefined
        ? {}
        : { providerPin: { endpoint: profile.providerPin, contextWindow: profile.contextWindow } }),
    }),
  };
}

function pickProviderName(profile: LoopProfile): string {
  if (profile.providerPin !== undefined) {
    return 'OpenRouter';
  }

  if (profile.api === 'anthropic-messages') {
    return 'Claude';
  }

  return profile.planLogin ? 'ChatGPT' : 'OpenAI';
}

// The account and the plan of a ChatGPT plan login are empty here: the server fills them from the
// model gateway's login, because the profile holds no login.
function pickCredential(profile: LoopProfile): LoopTurnProfile['credential'] {
  if (!profile.planLogin) {
    return { kind: 'api_key' };
  }

  return profile.api === 'anthropic-messages'
    ? { kind: 'claude_plan' }
    : { kind: 'chatgpt_plan', accountID: '', planType: '' };
}

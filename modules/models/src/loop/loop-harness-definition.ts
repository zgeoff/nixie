import type { GrantSpec } from '@heynixie/sandbox';
import { listModelAPIGlobs } from '@heynixie/wire/gateway';
import { harnessCapabilities } from '@heynixie/wire/guest';
import type { LoopTurnProfile } from '@heynixie/wire/loop';
import type { HarnessDefinition } from '../model/harness';
import { harnessRoles } from '../role/harness-roles';
import type { ModelProfile, ReasoningEffort } from '../types';
import { loopProfileSchema } from './loop-profile-schema';

// The fields of a loop profile beyond the 6 every harness has.
export interface LoopProfile extends ModelProfile {
  readonly harness: 'loop';
  readonly api: LoopTurnProfile['api'];
  readonly effort: ReasoningEffort;

  // in tokens
  readonly contextWindow: number;

  // the most images, and image bytes, that one request carries
  readonly images: { readonly count: number; readonly bytes: number };
  readonly cacheTTL: '5m' | '1h';

  // true when the credential is a plan login: a Claude plan on anthropic-messages, and a ChatGPT
  // plan on openai-responses
  readonly planLogin: boolean;
  readonly toolSearch: boolean;
}

export const loopHarnessDefinition: HarnessDefinition<'loop', LoopProfile> = {
  id: 'loop',
  profileSchema: loopProfileSchema,
  bind: (profile) => ({
    id: 'loop',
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

    // a check sends one request frame, so the checker starts the same entry as a turn
    guest: { package: 'loop', entries: { turn: 'main', check: 'main' } },
    imageKey: 'loop',
    sizeRows: { conversation: 'loop', systemTask: 'loop' },
    toolUseMetaKey: null,
    toolCallWaitMs: null,
    capabilities: harnessCapabilities.loop,
    roles: harnessRoles.loop,
    providerName: pickProviderName(profile),
    secretHeader:
      profile.api === 'anthropic-messages' && !profile.planLogin ? 'x-api-key' : 'bearer',
    contextWindow: profile.contextWindow,
    rewritesRequests: false,
    toTurnProfile: (use) => ({
      harness: 'loop',
      api: profile.api,
      model: profile.model,
      baseURL: profile.baseURL,
      effort: profile.effort,
      cacheLifetime: use === 'one-off' || profile.cacheTTL === '5m' ? 'short' : 'long',
      credential: pickCredential(profile),
    }),
  }),
  session: null,
};

function pickProviderName(profile: LoopProfile): string {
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

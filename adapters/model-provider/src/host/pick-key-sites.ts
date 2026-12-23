import { CREDENTIAL_STAND_IN } from '../constants.ts';
import type { ProviderProfile } from '../types.ts';

// The one place that a profile's key goes, as the secrets service binds it.
export interface KeySites {
  readonly origins: readonly string[];
  readonly paths: readonly string[];
  readonly methods: readonly ['POST'];
  readonly placement: {
    readonly kind: 'stand-in';
    readonly header: 'x-api-key' | 'authorization';
    readonly standIn: string;
    readonly scheme?: 'bearer';
  };
}

// The key goes only under the profile's base URL, in place of the guest's stand-in for it. The
// Messages API takes an API key in x-api-key. A plan login and the Responses API take a bearer token.
export function pickKeySites(
  profile: Pick<ProviderProfile, 'api' | 'baseURL' | 'credential'>,
): KeySites {
  const base = new URL(profile.baseURL);

  const isKeyHeader = profile.api === 'anthropic-messages' && profile.credential.kind === 'api_key';

  return {
    origins: [base.origin],
    paths: [base.pathname],
    methods: ['POST'],
    placement: {
      kind: 'stand-in',
      standIn: CREDENTIAL_STAND_IN,
      ...(isKeyHeader ? { header: 'x-api-key' } : { header: 'authorization', scheme: 'bearer' }),
    },
  };
}

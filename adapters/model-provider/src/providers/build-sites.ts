import { CREDENTIAL_STAND_IN } from '../constants.ts';
import type { ProviderProfile } from '../types.ts';
import type { ProviderSites } from './types.ts';

// The credential goes to the one address that answers model requests, in the header that the guest
// sends its stand-in in. The Messages API takes a key in x-api-key, and everything else is a bearer
// token.
export function buildSites(
  route: Pick<ProviderProfile, 'api' | 'baseURL' | 'credential'>,
): ProviderSites {
  const base = new URL(route.baseURL);

  const root = base.pathname.replace(/\/+$/u, '');
  const isKeyHeader = route.api === 'anthropic-messages' && route.credential.kind === 'api_key';

  return {
    origins: [base.origin],
    paths: [route.api === 'anthropic-messages' ? `${root}/v1/messages` : `${root}/responses`],
    methods: ['POST'],
    placement: {
      kind: 'stand-in',
      standIn: CREDENTIAL_STAND_IN,
      ...(isKeyHeader ? { header: 'x-api-key' } : { header: 'authorization', scheme: 'bearer' }),
    },
  };
}

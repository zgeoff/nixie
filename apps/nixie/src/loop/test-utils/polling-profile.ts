import type { ProviderProfile } from '@heynixie/model-provider';

// The profile the polling tests start nixie with. The scripted provider answers, so nothing reaches
// the base URL.
export const POLLING_PROFILE: ProviderProfile = {
  api: 'anthropic-messages',
  model: 'orchard-large',
  baseURL: 'https://models.orchard.test/v1',
  credential: { kind: 'api_key' },
  effort: 'medium',
  cacheLifetime: 'short',
};

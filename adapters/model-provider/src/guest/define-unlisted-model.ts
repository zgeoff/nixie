import type { Api, Model } from '@earendil-works/pi-ai';
import type { ProviderProfile } from '../types.ts';

const MAX_OUTPUT_TOKENS = 32_000;

// A model that the package's list doesn't hold, such as one that runs at home. It costs nothing
// here, because the host prices each request. A model that sees no picture is sent none, so a picture
// that comes is one to send.
export function defineUnlistedModel(
  profile: ProviderProfile,
  provider: string,
  contextWindow: number,
): Model<Api> {
  return {
    type: 'chat',
    id: profile.model,
    name: profile.model,
    api: profile.api,
    provider,
    baseUrl: profile.baseURL,
    reasoning: true,
    input: ['text', 'image'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens: Math.min(MAX_OUTPUT_TOKENS, Math.floor(contextWindow / 4)),
  };
}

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

    // Without one, the package lowers xhigh and max, and says nothing. The Messages API still gets one
    // number of tokens for high, xhigh and max when the model isn't a Claude.
    thinkingLevelMap: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    ...(isClaude(profile.model) ? { compat: { forceAdaptiveThinking: true } } : {}),
    maxTokens: Math.min(MAX_OUTPUT_TOKENS, Math.floor(contextWindow / 4)),
  };
}

// The list holds each older Claude, so one it lacks is newer, and takes the effort itself. The
// package otherwise sends a number of tokens to think with in its place.
function isClaude(model: string): boolean {
  return /^(?:~?anthropic\/)?claude-/u.test(model);
}

import type { Api, Model } from '@earendil-works/pi-ai';

// The model gateway refuses a body that sets fallbacks, and a message thread would keep the
// request's state in the package and send the next request as a continuation.
export function defineAnthropicModel(listed: Model<Api>, baseURL: string): Model<Api> {
  return {
    ...listed,
    baseUrl: baseURL,
    compat: { ...listed.compat, allowedFallbackModels: [], supportsMessageThreads: false },
  };
}

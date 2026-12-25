import {
  createAnthropicKey,
  createChatgptPlan,
  createClaudePlan,
  createOpenRouter,
  createOpenaiKey,
} from '@heynixie/model-provider';

// The providers that nixie ships with, in the order the page shows them.
export function listShippedProviders() {
  return [
    createClaudePlan(),
    createChatgptPlan(),
    createAnthropicKey(),
    createOpenaiKey(),
    createOpenRouter(),
  ] as const;
}

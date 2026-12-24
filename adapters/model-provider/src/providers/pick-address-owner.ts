import { createAnthropicKey } from './create-anthropic-key.ts';
import { createChatgptPlan } from './create-chatgpt-plan.ts';
import { createOpenRouter } from './create-open-router.ts';
import { createOpenaiKey } from './create-openai-key.ts';

const CHATGPT_PLAN = createChatgptPlan();

// A Claude plan has the address of the Anthropic API, so it needs no entry of its own.
const OWNERS = [
  ...[createAnthropicKey(), createOpenaiKey(), createOpenRouter()].map((provider) => ({
    id: provider.id,
    origins: [provider.reaches.origin],
  })),
  {
    id: CHATGPT_PLAN.id,
    origins: [CHATGPT_PLAN.reaches.origin, CHATGPT_PLAN.connect.signInOrigin],
  },
];

// The provider that would get a key sent to an address, whatever its path and the API and credential
// beside it, or null for an address of no provider that nixie ships with.
export function pickAddressOwner(baseURL: string): string | null {
  const origin = new URL(baseURL).origin;

  return OWNERS.find((owner) => owner.origins.includes(origin))?.id ?? null;
}

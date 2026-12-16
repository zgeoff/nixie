import type { ProviderProfile } from '@heynixie/model-provider';
import { GUEST_TOOL_PORT } from '@heynixie/sandbox';

// The profile a guest reads: the same model and route, with its base URL on the guest's tool route
// in place of the provider's origin, which only the broker reaches.
export function toGuestProfile(profile: ProviderProfile): ProviderProfile {
  const base = new URL(profile.baseURL);

  return {
    ...profile,
    baseURL: `http://127.0.0.1:${String(GUEST_TOOL_PORT)}${base.pathname.replace(/\/+$/u, '')}`,
  };
}

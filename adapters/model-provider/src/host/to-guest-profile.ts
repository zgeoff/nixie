import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import type { ProviderProfile } from '../types.ts';

// The profile a guest reads: the same model and route, with its base URL on the guest's own loopback,
// under the ID of its request, in place of the provider's origin.
export function toGuestProfile(profile: ProviderProfile, requestID: string): ProviderProfile {
  const path = new URL(profile.baseURL).pathname.replace(/\/+$/u, '');

  return {
    ...profile,
    baseURL: `http://127.0.0.1:${String(GUEST_TOOL_PORT)}/${requestID}${path}`,
  };
}

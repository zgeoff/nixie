import type { GrantRequest } from '@heynixie/credentials';
import { planLogin } from '../loop/plan-login';
import type { HarnessProfile } from '../types';

// What names a profile's broker secret: its credential, header and host, so profiles that share
// all three share a secret.
export function buildModelGrantRequest(
  profile: HarnessProfile,
  secretHeader: GrantRequest['header'],
): GrantRequest {
  return {
    profileID: profile.id,
    credential: profile.credential,

    // A plan route's secret is the route's own key, so each plan profile keeps a secret of its own.
    heldBy: planLogin.isProfile(profile) ? 'profile' : 'credential',
    header: secretHeader,
    host: new URL(profile.baseURL).hostname,
  };
}

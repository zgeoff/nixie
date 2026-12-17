import type { RouteProfile, StoredProfile } from '../types.ts';

// The settings the provider's profile parser reads: the route always from the binding, the rest
// from the stored profile.
export function buildProfileInput(
  route: RouteProfile,
  stored: Pick<StoredProfile, 'model' | 'effort' | 'cacheLifetime' | 'maxTokens'>,
): Readonly<Record<string, unknown>> {
  return {
    api: route.api,
    baseURL: route.baseURL,
    credential: route.credential.kind,
    ...(route.credential.accountID === undefined ? {} : { accountID: route.credential.accountID }),
    ...(route.credential.planType === undefined ? {} : { planType: route.credential.planType }),
    model: stored.model,
    effort: stored.effort,
    ...(stored.cacheLifetime === null ? {} : { cacheLifetime: stored.cacheLifetime }),
    ...(stored.maxTokens === null ? {} : { maxTokens: stored.maxTokens }),
  };
}

import type { ModelsOptions, ReadProfile, RouteProfile, StoredProfile } from '../types.ts';
import { buildProfileInput } from './build-profile-input.ts';

// A stored profile as a request would run it, on the binding's route, or the reason it can't run.
export function pickReadProfile<Profile extends RouteProfile, Prices>(
  profileID: string,
  stored: StoredProfile,
  options: Pick<ModelsOptions<Profile, Prices>, 'bootstrap' | 'parseProfile' | 'parsePrices'>,
): ReadProfile<Profile, Prices> {
  if (options.bootstrap === null) {
    return {
      kind: 'invalid',
      issue: `the profile ${profileID} has no model binding to run on: set NIXIE_MODEL_API and the other NIXIE_MODEL_* settings`,
    };
  }

  const parsed = options.parseProfile(buildProfileInput(options.bootstrap.profile, stored));

  if (parsed.kind === 'invalid') {
    return { kind: 'invalid', issue: `the profile ${profileID} no longer reads: ${parsed.issue}` };
  }

  if (stored.prices === null) {
    return {
      kind: 'valid',
      profile: parsed.value,
      contextWindow: stored.contextWindow,
      prices: null,
      changedAtMs: stored.changedAtMs,
    };
  }

  const prices = options.parsePrices(stored.prices);

  if (prices.kind === 'invalid') {
    return {
      kind: 'invalid',
      issue: `the prices of the profile ${profileID} no longer read: ${prices.issue}`,
    };
  }

  return {
    kind: 'valid',
    profile: parsed.value,
    contextWindow: stored.contextWindow,
    prices: prices.value,
    changedAtMs: stored.changedAtMs,
  };
}

import type { ModelUsage } from '@heynixie/agent';
import type { AnswerPricer, AnswerSource, EffectiveProfile, RouteProfile } from '../types.ts';

export interface AnswerPriceFacts<Profile extends RouteProfile, Prices> {
  readonly effective: EffectiveProfile<Profile, Prices>;
  readonly makePricer: (profile: Profile, prices: Prices | null) => AnswerPricer | null;
  readonly usage: ModelUsage;
  readonly source: AnswerSource;

  // when the request went out, stamped in the transaction that recorded it
  readonly startedAtMs: number;
}

// A request is priced at the rates in force when it went out, or not at all. A change to the
// role's choice or to its profile that landed while it ran gives null, so a capped run stops and
// never counts the usage as free. A change to any other profile leaves the price alone.
export function pickAnswerPrice<Profile extends RouteProfile, Prices>(
  facts: AnswerPriceFacts<Profile, Prices>,
): number | null {
  if (facts.effective.kind !== 'set' || facts.effective.prices === null) {
    return null;
  }

  const changedAtMs = facts.effective.changedAtMs;

  if (changedAtMs !== null && changedAtMs >= facts.startedAtMs) {
    return null;
  }

  // The prices belong to the profile's model, and only an exact match takes them, whatever the
  // injected pricer checks.
  if (facts.source.model !== facts.effective.profile.model) {
    return null;
  }

  const pricer = facts.makePricer(facts.effective.profile, facts.effective.prices);

  return pricer === null ? null : pricer(facts.usage, facts.source);
}

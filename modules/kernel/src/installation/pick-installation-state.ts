import type { InstallationFacts, InstallationState } from './types.ts';

// A store counts as empty only with nothing in it but tables: no installation row, no actor, no
// event and no bound key. Anything else with no installation row was left part way, and an
// installation whose key check is gone is damaged.
export function pickInstallationState(facts: InstallationFacts): InstallationState {
  if (facts.row !== null) {
    return facts.keyBound ? facts.row.state : 'unkeyed';
  }

  if (facts.actorCount === 0 && !facts.hasEvents && !facts.keyBound) {
    return 'empty';
  }

  return 'partial';
}

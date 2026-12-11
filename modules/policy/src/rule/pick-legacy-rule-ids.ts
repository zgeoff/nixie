import { isPlaceRuleID } from '../place/place-rule-ids';
import type { RuleEntry } from '../types';

// The allow rules that name no destinations and cover an effect beyond read and fetch. Such a rule
// let a send or a write reach only your own places, the places you know and the places of the task
// run, so a deployment of that time keeps the reading until its rules say otherwise.
export function pickLegacyRuleIDs(entries: readonly RuleEntry[]): readonly string[] {
  return entries
    .filter(
      (entry) =>
        entry.rule.outcome === 'allow' &&
        entry.rule.destinations === undefined &&
        !isPlaceRuleID(entry.id) &&
        (entry.rule.effects === undefined ||
          entry.rule.effects.some((effect) => effect !== 'read' && effect !== 'fetch')),
    )
    .map((entry) => entry.id)
    .toSorted();
}

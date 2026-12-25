import type { JsonObject } from '@heynixie/events';
import type { V1BlockRuleChange } from '../types.ts';

// The two reasons that v1 gives when you block or unblock a place. Neither names the place.
const KNOWN_REASONS: ReadonlySet<string> = new Set([
  'Added a place to the blocked rule',
  'Removed a place from the blocked rule',
]);

export function isKnownReason(reason: string): boolean {
  return KNOWN_REASONS.has(reason);
}

// What the history keeps of a change to a block rule: no list and no hash of one, because the places
// feature alone keeps the list, where a forget reaches it. A change that removed the rule held no list,
// and keeps saying so.
export function buildRuleChangePayload(change: V1BlockRuleChange): JsonObject {
  return {
    changeID: change.changeID,
    ruleID: change.ruleID,
    changedBy: change.changedBy,
    ...(isKnownReason(change.reason) ? { reason: change.reason } : {}),
    ...(change.hasRule ? { isListLeftOut: true } : { ruleHash: null, sentence: null }),
  };
}

import type { JsonObject } from '@heynixie/events';
import type { V1BlockRuleChange } from '../types.ts';

// The two reasons that v1 itself wrote for a change to a block rule. Neither names the place.
const KNOWN_REASONS: ReadonlySet<string> = new Set([
  'Added a place to the blocked rule',
  'Removed a place from the blocked rule',
]);

export function isKnownReason(reason: string): boolean {
  return KNOWN_REASONS.has(reason);
}

// What the history keeps of a change to a block rule. v1 wrote the whole list into each one, where no
// forget of a place could reach it, and the rule's hash would confirm a guess at the list. A change
// that removed the rule held no list, and keeps saying so.
export function buildRuleChangePayload(change: V1BlockRuleChange): JsonObject {
  return {
    changeID: change.changeID,
    ruleID: change.ruleID,
    changedBy: change.changedBy,
    ...(isKnownReason(change.reason) ? { reason: change.reason } : {}),
    ...(change.hasRule ? { isListLeftOut: true } : { ruleHash: null, sentence: null }),
  };
}

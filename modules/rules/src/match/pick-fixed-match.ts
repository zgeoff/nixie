import type { RuleBody, RuleMatch, RuledAction } from '../types.ts';
import { filterHeldLists } from './filter-held-lists.ts';
import { isFieldsMatch } from './is-fields-match.ts';

// Whether everything of a rule but its condition fits the action. error: it turns on a list of
// places that couldn't be read. A list fits more when it holds more, and a block takes away what the
// rule fits, so the rule and its blocks are read against opposite guesses.
export function pickFixedMatch(rule: RuleBody, action: RuledAction): RuleMatch {
  // A list with no time is one that may hold the place, so the action as it stands is the wider guess.
  const least = filterHeldLists(action, (list) => list.sinceSeq !== null);
  const isLive = rule.expiresAtMs === undefined || action.atMs < rule.expiresAtMs;

  if (!isLive || !isRuleMatch(rule, action) || isBlocked(rule, least)) {
    return 'miss';
  }

  return isRuleMatch(rule, least) && !isBlocked(rule, action) ? 'match' : 'error';
}

function isRuleMatch(rule: RuleBody, action: RuledAction): boolean {
  return isFieldsMatch(rule, action, rule.ruling === 'allow');
}

// A block reads the lists the other way to its rule, so an action that a block covers only in part
// gets the stricter outcome.
function isBlocked(rule: RuleBody, action: RuledAction): boolean {
  return (rule.except ?? []).some((block) => isFieldsMatch(block, action, rule.ruling !== 'allow'));
}

import { PLACE_LIST_NAME } from '../constants.ts';
import { filterHeldLists } from '../match/filter-held-lists.ts';
import { isPlacesMatch } from '../match/is-places-match.ts';
import type { RuledAction, StoredRule } from '../types.ts';

// The rules with a later word on the action than the given time: each that changed since, a restore
// included, and each that catches a place through a list the place joined since, or through one that
// couldn't be read. Every rule when the time is null.
export function collectRulesSince<Rule extends StoredRule>(
  stored: readonly Rule[],
  action: RuledAction,
  afterMs: number | null,
): readonly Rule[] {
  if (afterMs === null) {
    return stored;
  }

  const joined = filterHeldLists(action, (list) => list.sinceMs === null || list.sinceMs > afterMs);

  return stored.filter((rule) => rule.changedAtMs > afterMs || isCaughtByList(rule, joined));
}

// Whether a list that the rule names catches one of the places.
function isCaughtByList(rule: StoredRule, action: RuledAction): boolean {
  const destinations = rule.body?.impact?.destinations ?? 'none';

  if (destinations === 'none') {
    return false;
  }

  const listed = destinations.flatMap((entry) => {
    const names = (entry.in ?? []).filter((name) => PLACE_LIST_NAME.test(name));

    return names.length === 0 ? [] : [{ ...entry, in: names }];
  });

  return listed.length > 0 && isPlacesMatch(listed, action.impact, false);
}

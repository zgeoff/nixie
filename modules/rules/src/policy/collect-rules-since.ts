import { PLACE_LIST_NAME } from '../constants.ts';
import { filterHeldLists } from '../match/filter-held-lists.ts';
import { isPlacesMatch } from '../match/is-places-match.ts';
import type { MatchFields, RuledAction, StoredRule } from '../types.ts';

// The rules with a later word on the action than the given time: each that changed since, a restore
// included, each that catches a place through a list the place joined since, or through one that
// couldn't be read, and each that such an unread list may exempt. Every rule when the time is null.
export function collectRulesSince<Rule extends StoredRule>(
  stored: readonly Rule[],
  action: RuledAction,
  afterMs: number | null,
): readonly Rule[] {
  if (afterMs === null) {
    return stored;
  }

  const joined = filterHeldLists(action, (list) => list.sinceMs === null || list.sinceMs > afterMs);
  const unread = filterHeldLists(action, (list) => list.sinceMs === null);

  return stored.filter(
    (rule) =>
      rule.changedAtMs > afterMs ||
      isCaughtByList(rule.body, joined) ||
      (rule.body?.except ?? []).some((block) => isCaughtByList(block, unread)),
  );
}

// Whether a list that the fields name catches one of the places.
function isCaughtByList(fields: MatchFields | null, action: RuledAction): boolean {
  const destinations = fields?.impact?.destinations ?? 'none';

  if (destinations === 'none') {
    return false;
  }

  const listed = destinations.flatMap((entry) => {
    const names = (entry.in ?? []).filter((name) => PLACE_LIST_NAME.test(name));

    return names.length === 0 ? [] : [{ ...entry, in: names }];
  });

  return listed.length > 0 && isPlacesMatch(listed, action.impact, false);
}

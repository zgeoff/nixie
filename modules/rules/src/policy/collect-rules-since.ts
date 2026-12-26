import { PLACE_LIST_NAME } from '../constants.ts';
import { filterHeldLists } from '../match/filter-held-lists.ts';
import { isPlacesMatch } from '../match/is-places-match.ts';
import type { MatchFields, RuledAction, StoredRule } from '../types.ts';

// The rules with a later word on the action than the given place in the log, or every rule for null:
// each that changed since, each that catches a place through a list it joined since or an unread one,
// and each that an unread list may exempt. The clock can be set back, so no time is compared.
export function collectRulesSince<Rule extends StoredRule>(
  stored: readonly Rule[],
  action: RuledAction,
  afterSeq: number | null,
): readonly Rule[] {
  if (afterSeq === null) {
    return stored;
  }

  const joined = filterHeldLists(
    action,
    (list) => list.sinceSeq === null || list.sinceSeq > afterSeq,
  );

  const unread = filterHeldLists(action, (list) => list.sinceSeq === null);

  return stored.filter(
    (rule) =>
      rule.changedSeq > afterSeq ||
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

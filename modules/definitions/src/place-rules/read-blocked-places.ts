import { toPlaceRuleID } from '@heynixie/policy/place';
import { isDestinationKeyword } from '@heynixie/policy/rules';
import type { Kysely } from 'kysely';
import { readCurrentRule } from '../runtime/read-current-rule';

// The destinations that the place-blocked rules in force list. Both the rule for sites and the
// personal one count, and a keyword is no place.
export async function readBlockedPlaces(db: Kysely<unknown>): Promise<readonly string[]> {
  const rules = await Promise.all(
    (['sites', 'personal'] as const).map((scope) => readCurrentRule(db, toPlaceRuleID(scope))),
  );

  return rules.flatMap((rule) =>
    (rule?.rule.destinations ?? []).filter((pattern) => !isDestinationKeyword(pattern)),
  );
}

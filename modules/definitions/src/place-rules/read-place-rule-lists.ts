import type { PlaceRuleLists } from '@heynixie/policy/place';
import { toPlaceRuleID } from '@heynixie/policy/place';
import { isDestinationKeyword } from '@heynixie/policy/rules';
import type { Kysely } from 'kysely';
import { readCurrentRule } from '../runtime/read-current-rule';

// The places that the place rules in force list, by what each rule does. Both the rules for sites
// and the personal ones count, and a keyword is no place.
export async function readPlaceRuleLists(db: Kysely<unknown>): Promise<PlaceRuleLists> {
  const read = async (base: 'blocked' | 'read' | 'act'): Promise<readonly string[]> => {
    const rules = await Promise.all(
      (['sites', 'personal'] as const).map((scope) =>
        readCurrentRule(db, toPlaceRuleID(base, scope)),
      ),
    );

    return rules.flatMap((rule) =>
      (rule?.rule.destinations ?? []).filter((pattern) => !isDestinationKeyword(pattern)),
    );
  };

  return {
    blocked: await read('blocked'),
    read: await read('read'),
    act: await read('act'),
  };
}

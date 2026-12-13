import type { PlaceKey } from '@heynixie/policy/place';
import {
  buildPlaceRuleBody,
  pickPlaceRuleScope,
  toPlaceRuleID,
  toPlaceRulePattern,
} from '@heynixie/policy/place';
import type { ProposalContext } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import { readCurrentRule } from '../runtime/read-current-rule';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';

type PlaceRuleBase = 'blocked' | 'read' | 'act';

export interface PlaceRulePattern {
  readonly base: PlaceRuleBase;
  readonly key: PlaceKey;
  readonly isListed: boolean;
}

// Puts a place into the place rule of its kind or takes it out, as a change of the user's own. A
// rule that would list no place is removed, except place-act, which keeps its @owner. The caller
// runs the in-force seed after the transaction's writes.
export async function writePlaceRulePattern(
  tx: Transaction<unknown>,
  context: ProposalContext,
  change: PlaceRulePattern,
): Promise<boolean> {
  const ruleID = toPlaceRuleID(change.base, pickPlaceRuleScope(change.key));
  const pattern = toPlaceRulePattern(change.key);

  const current = await readCurrentRule(tx, ruleID);

  const held = current?.rule.destinations ?? [];
  const isHeld = held.some((listed) => listed.toLowerCase() === pattern.toLowerCase());

  if (isHeld === change.isListed) {
    return false;
  }

  const next = change.isListed
    ? [...held, pattern]
    : held.filter((listed) => listed.toLowerCase() !== pattern.toLowerCase());

  const places = next.filter((listed) => listed !== '@self' && listed !== '@owner');

  if (current === null) {
    const body = buildPlaceRuleBody(change.base, places);

    if (body !== null) {
      await writeRuntimeRuleInTransaction(tx, context, {
        ruleID,
        rule: body,
        changedBy: 'owner',
        reason: describeChange(change),
      });
    }

    return body !== null;
  }

  const { id: _id, ...body } = current.rule;

  await writeRuntimeRuleInTransaction(tx, context, {
    ruleID,
    rule:
      next.length === 0 || (change.base !== 'act' && places.length === 0)
        ? null
        : { ...body, destinations: next },
    changedBy: 'owner',
    reason: describeChange(change),
  });

  return true;
}

function describeChange(change: PlaceRulePattern): string {
  return `${change.isListed ? 'Added a place to' : 'Removed a place from'} the ${change.base} rule`;
}

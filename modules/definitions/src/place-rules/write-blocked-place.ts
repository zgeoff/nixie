import type { PlaceKey } from '@heynixie/policy/place';
import {
  buildBlockedPlaceRule,
  pickPlaceRuleScope,
  toPlaceRuleID,
  toPlaceRulePattern,
} from '@heynixie/policy/place';
import type { ProposalContext } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import { readCurrentRule } from '../runtime/read-current-rule';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';

export interface BlockedPlaceChange {
  readonly key: PlaceKey;
  readonly isListed: boolean;
}

// Puts a place into the place-blocked rule of its kind or takes it out, as a change of the user's
// own. A rule that would list no place is removed. The caller runs the in-force seed after the
// transaction's writes.
export async function writeBlockedPlace(
  tx: Transaction<unknown>,
  context: ProposalContext,
  change: BlockedPlaceChange,
): Promise<boolean> {
  const ruleID = toPlaceRuleID(pickPlaceRuleScope(change.key));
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

  if (current === null) {
    const body = buildBlockedPlaceRule(next);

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
    rule: next.length === 0 ? null : { ...body, destinations: next },
    changedBy: 'owner',
    reason: describeChange(change),
  });

  return true;
}

function describeChange(change: BlockedPlaceChange): string {
  return `${change.isListed ? 'Added a place to' : 'Removed a place from'} the blocked rule`;
}

import { readRulesInForce } from '@heynixie/definitions';
import { readEntryFacts } from '../entry/read-entry-facts';
import type { VaultContext } from '../types';
import { isGroupWidening } from './is-group-widening';
import { readGroupShortIDs } from './read-group-short-ids';

export interface GroupMoveRequest {
  readonly account: string;

  // the name of the group that the update gives the entry
  readonly group: string;
}

// Whether the update moves the entry to a group that an allow rule in force covers and the entry's
// own group lacks. An entry or a group that is not there widens nothing: the update refuses it.
export async function readGroupWidening(
  context: Pick<VaultContext, 'log' | 'clock'>,
  request: GroupMoveRequest,
): Promise<boolean> {
  const db = context.log.writer.db;

  const entry = await readEntryFacts(db, request.account);
  const shortIDs = await readGroupShortIDs(db, [request.group]);

  const target = shortIDs.get(request.group);

  if (entry === null || target === undefined) {
    return false;
  }

  const inForce = await readRulesInForce(db);

  return isGroupWidening(
    inForce.map((inForceRule) => inForceRule.rule.rule),
    { fromShortID: entry.groupShortID, toShortID: target },
    context.clock.now(),
  );
}

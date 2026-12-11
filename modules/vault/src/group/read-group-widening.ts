import { readRulesInForce } from '@heynixie/definitions';
import { readEntryFacts } from '../entry/read-entry-facts';
import type { VaultContext, VaultRowReader } from '../types';
import { isGroupWidening } from './is-group-widening';
import { readGroupShortIDs } from './read-group-short-ids';

export interface GroupMoveRequest {
  readonly account: string;

  // the name of the group that the update gives the entry
  readonly group: string;
}

// Whether the update moves the entry to a group that an allow rule in force covers and the entry's
// own group lacks. An entry or a group that is not there widens nothing: the update refuses it.
export function readGroupWidening(
  context: Pick<VaultContext, 'log' | 'clock'>,
  request: GroupMoveRequest,
): Promise<boolean> {
  return readGroupWideningIn(context.log.writer.db, context.clock.now(), request);
}

// The same check, read through a reader that a write transaction may be, so a write can check the
// state it commits against.
export async function readGroupWideningIn(
  db: VaultRowReader,
  nowMs: number,
  request: GroupMoveRequest,
): Promise<boolean> {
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
    nowMs,
  );
}

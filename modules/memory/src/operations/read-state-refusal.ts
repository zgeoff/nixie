import type { WriteTx } from '@heynixie/core';
import type { ItemRow, Refused } from '../types.ts';
import { readItemContent } from './read-item-content.ts';
import { readPinnedCoreRefusal } from './read-pinned-core-refusal.ts';

export type StateChange = 'retire' | 'restore';

// Why the item can't move to the state, or undefined when it can. A restored pinned item rejoins
// the pinned core, so it must fit the budget.
export function readStateRefusal(
  tx: WriteTx,
  change: StateChange,
  row: ItemRow,
  pinnedCoreTokens: number,
): Refused | undefined {
  if (change === 'retire') {
    return row.state === 'active'
      ? undefined
      : { kind: 'refused', code: 'NOT_ACTIVE', message: `item ${row.shortID} is already retired` };
  }

  if (row.state !== 'retired') {
    return { kind: 'refused', code: 'NOT_RETIRED', message: `item ${row.shortID} is not retired` };
  }

  if (row.untilMs !== null && row.untilMs <= tx.nowMs) {
    return {
      kind: 'refused',
      code: 'UNTIL_PASSED',
      message: `item ${row.shortID} has passed its end time; edit until first, then restore it`,
    };
  }

  const content = row.contentEventID === null ? null : readItemContent(tx, row.contentEventID);

  return row.isPinned
    ? readPinnedCoreRefusal(tx, pinnedCoreTokens, row.itemID, content?.text ?? '')
    : undefined;
}

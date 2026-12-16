import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { ITEM_SUBJECT_TYPE } from '../constants.ts';
import { parseItemVersionInput } from '../inputs/parse-item-version-input.ts';
import type { ItemRow, ItemVersionInput, Refused, WriteOutput } from '../types.ts';
import { pickVersionRefusal } from './pick-version-refusal.ts';
import { readItemContent } from './read-item-content.ts';
import { readItem } from './read-item.ts';
import { readPinnedCoreRefusal } from './read-pinned-core-refusal.ts';

type StateChange = 'retire' | 'restore';

// Retiring keeps the item for history and takes it out of search and turns; restoring brings it
// back. Neither changes the version, which only an edit moves.
export function buildChangeState(
  change: StateChange,
  pinnedCoreTokens: number,
): Operation<ItemVersionInput, WriteOutput> {
  return operation<ItemVersionInput, WriteOutput>({
    parse: parseItemVersionInput,

    run(tx, input) {
      const row = readItem(tx, input.item);
      const stale = pickVersionRefusal(input.item, row, input.version);

      if (row === undefined || stale !== undefined) {
        return stale ?? { kind: 'refused', code: 'NOT_FOUND', message: `no item ${input.item}` };
      }

      const refusal = readChangeRefusal(tx, change, row, pinnedCoreTokens);

      if (refusal !== undefined) {
        return refusal;
      }

      tx.append({
        kind: change === 'retire' ? 'memory.retired' : 'memory.restored',
        subject: { type: ITEM_SUBJECT_TYPE, id: row.itemID },
        payload: change === 'retire' ? { isLapse: false } : {},
      });

      return { kind: 'written', itemID: row.itemID, shortID: row.shortID, version: row.version };
    },
  });
}

function readChangeRefusal(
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

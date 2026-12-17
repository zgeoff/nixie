import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { ITEM_SUBJECT_TYPE } from '../constants.ts';
import { parsePinInput } from '../inputs/parse-pin-input.ts';
import type { PinInput, WriteOutput } from '../types.ts';
import { pickVersionRefusal } from './pick-version-refusal.ts';
import { readItemContent } from './read-item-content.ts';
import { readItem } from './read-item.ts';
import { readPinnedCoreRefusal } from './read-pinned-core-refusal.ts';

// A pinned item goes into every turn. Pinning an item that is already pinned writes nothing.
export function buildPin(pinnedCoreTokens: number): Operation<PinInput, WriteOutput> {
  return operation<PinInput, WriteOutput>({
    parse: parsePinInput,

    run(tx, input) {
      const row = readItem(tx, input.item);
      const stale = pickVersionRefusal(input.item, row, input.version);

      if (row === undefined || stale !== undefined) {
        return stale ?? { kind: 'refused', code: 'NOT_FOUND', message: `no item ${input.item}` };
      }

      if (row.state !== 'active') {
        return {
          kind: 'refused',
          code: 'NOT_ACTIVE',
          message: `item ${row.shortID} is retired; restore it before you pin it`,
        };
      }

      const written = {
        kind: 'written',
        itemID: row.itemID,
        shortID: row.shortID,
        version: row.version,
      } as const;

      if (row.isPinned === input.isPinned) {
        return written;
      }

      const content = row.contentEventID === null ? null : readItemContent(tx, row.contentEventID);

      const refusal = input.isPinned
        ? readPinnedCoreRefusal(tx, pinnedCoreTokens, row.itemID, content?.text ?? '')
        : undefined;

      if (refusal !== undefined) {
        return refusal;
      }

      tx.append({
        kind: 'memory.pinned',
        subject: { type: ITEM_SUBJECT_TYPE, id: row.itemID },
        open: { provenance: tx.actor.role === 'owner' ? 'owner' : 'untrusted' },
        payload: { isPinned: input.isPinned },
      });

      return written;
    },
  });
}

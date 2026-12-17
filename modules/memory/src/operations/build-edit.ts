import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { CITES_ROLE, EVENT_TARGET_TYPE, ITEM_SUBJECT_TYPE } from '../constants.ts';
import { parseEditInput } from '../inputs/parse-edit-input.ts';
import type { EditInput, ItemContent, WriteOutput } from '../types.ts';
import { pickContentRefusal } from './pick-content-refusal.ts';
import { pickVersionRefusal } from './pick-version-refusal.ts';
import { readCitedRefusal } from './read-cited-refusal.ts';
import { readItemContent } from './read-item-content.ts';
import { readItem } from './read-item.ts';
import { readPinnedCoreRefusal } from './read-pinned-core-refusal.ts';

// Writes a new version that keeps each field the input leaves out. The version is the owner's only
// when the owner wrote it.
export function buildEdit(pinnedCoreTokens: number): Operation<EditInput, WriteOutput> {
  return operation<EditInput, WriteOutput>({
    parse: parseEditInput,

    run(tx, input) {
      const row = readItem(tx, input.item);
      const stale = pickVersionRefusal(input.item, row, input.version);

      if (row === undefined || stale !== undefined) {
        return stale ?? { kind: 'refused', code: 'NOT_FOUND', message: `no item ${input.item}` };
      }

      const current = row.contentEventID === null ? null : readItemContent(tx, row.contentEventID);

      if (current === null) {
        return {
          kind: 'refused',
          code: 'NOT_FOUND',
          message: `item ${row.shortID} has no content`,
        };
      }

      const { item: _item, version: _version, ...changes } = input;
      const next: ItemContent = { ...current, ...changes };
      const isPinnedCore = row.isPinned && row.state === 'active';

      const refusal =
        pickContentRefusal(next, tx.nowMs) ??
        readCitedRefusal(tx, changes.eventIDs ?? []) ??
        (isPinnedCore
          ? readPinnedCoreRefusal(tx, pinnedCoreTokens, row.itemID, next.text)
          : undefined);

      if (refusal !== undefined) {
        return refusal;
      }

      const version = row.version + 1;
      const provenance = tx.actor.role === 'owner' ? 'owner' : 'untrusted';

      tx.append({
        kind: 'memory.edited',
        subject: { type: ITEM_SUBJECT_TYPE, id: row.itemID },
        references: next.eventIDs.map((eventID) => ({
          role: CITES_ROLE,
          target: { type: EVENT_TARGET_TYPE, id: eventID },
        })),
        open: { version, shortID: row.shortID, provenance },
        payload: { ...next, version },
      });

      return { kind: 'written', itemID: row.itemID, shortID: row.shortID, version };
    },
  });
}

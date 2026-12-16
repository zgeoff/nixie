import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { CITES_ROLE, EVENT_TARGET_TYPE, ITEM_SUBJECT_TYPE } from '../constants.ts';
import { parseRememberInput } from '../inputs/parse-remember-input.ts';
import type { RememberInput, WriteOutput } from '../types.ts';
import { pickContentRefusal } from './pick-content-refusal.ts';
import { readCitedRefusal } from './read-cited-refusal.ts';
import { readFreeShortID } from './read-free-short-id.ts';
import { readPinnedCoreRefusal } from './read-pinned-core-refusal.ts';

// Each cited event gets a cites reference, which copies no text, so forgetting that event leaves
// the item and shows the source as forgotten.
export function buildRemember(pinnedCoreTokens: number): Operation<RememberInput, WriteOutput> {
  return operation<RememberInput, WriteOutput>({
    parse: parseRememberInput,

    run(tx, input) {
      const itemID = tx.newID();

      const refusal =
        pickContentRefusal(input, tx.nowMs) ??
        readCitedRefusal(tx, input.eventIDs) ??
        (input.isPinned
          ? readPinnedCoreRefusal(tx, pinnedCoreTokens, itemID, input.text)
          : undefined);

      if (refusal !== undefined) {
        return refusal;
      }

      const shortID = readFreeShortID(tx, itemID);
      const provenance = tx.actor.role === 'owner' ? 'owner' : 'untrusted';

      tx.append({
        kind: 'memory.remembered',
        subject: { type: ITEM_SUBJECT_TYPE, id: itemID },
        references: input.eventIDs.map((eventID) => ({
          role: CITES_ROLE,
          target: { type: EVENT_TARGET_TYPE, id: eventID },
        })),
        open: { version: 1, shortID, provenance },
        payload: { ...input, itemID },
      });

      return { kind: 'written', itemID, shortID, version: 1 };
    },
  });
}

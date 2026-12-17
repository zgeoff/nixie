import type { WriteTx } from '@heynixie/core';
import type { Refused } from '../types.ts';
import { readItemContent } from './read-item-content.ts';

// The pinned core goes into every turn, so its texts together stay under a budget. About 4
// characters make a token: a budget needs a stable count more than an exact one.
export function readPinnedCoreRefusal(
  tx: WriteTx,
  budgetTokens: number,
  itemID: string,
  text: string,
): Refused | undefined {
  const others = tx.all(
    "SELECT content_event_id FROM memory_items WHERE state = 'active' AND is_pinned = 1 AND item_id != ?",
    itemID,
  );

  const usedTokens = others.reduce((sum, row) => {
    const eventID = row['content_event_id'];
    const content = typeof eventID === 'string' ? readItemContent(tx, eventID) : null;

    return sum + countTokens(content?.text ?? '');
  }, 0);

  const neededTokens = usedTokens + countTokens(text);

  return neededTokens <= budgetTokens
    ? undefined
    : {
        kind: 'refused',
        code: 'PINNED_CORE_FULL',
        message: `pinning this needs ${neededTokens} tokens of a ${budgetTokens}-token pinned core; unpin another item or shorten this one`,
      };
}

function countTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

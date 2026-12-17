import type { ReadTx } from '@heynixie/kernel';
import { PINNED_FLAG } from '../constants.ts';
import type { MemoryRefusal, MemoryScope } from '../types.ts';
import type { MemoryItems } from './build-memory-items.ts';

export interface PinnedCoreCheck {
  readonly budgetTokens: number;

  // the item that would join or stay in the core, left out of the others
  readonly itemID: string | null;
  readonly text: string;
}

// The pinned core goes into every turn, so its texts together stay under a budget. About 4
// characters make a token: a budget needs a stable count more than an exact one.
export async function readPinnedCoreRefusal(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  check: PinnedCoreCheck,
): Promise<MemoryRefusal | null> {
  const pinned = await items.list(tx, { flag: PINNED_FLAG });

  let usedTokens = 0;

  for (const head of pinned) {
    if (head.item.id !== check.itemID) {
      const read = await items.read(tx, head.item);

      const text = read.kind === 'found' ? read.item.body.text : '';

      usedTokens += countTokens(text);
    }
  }

  const neededTokens = usedTokens + countTokens(check.text);

  return neededTokens <= check.budgetTokens
    ? null
    : {
        code: 'PINNED_CORE_FULL',
        message: `pinning this needs ${neededTokens} tokens of a ${check.budgetTokens}-token pinned core; unpin another item or shorten this one`,
      };
}

function countTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

import type { ReadTx } from '@heynixie/kernel';
import { PINNED_FLAG } from '../constants.ts';
import type { MemoryRefusal, MemoryScope } from '../types.ts';
import type { MemoryItems } from './build-memory-items.ts';
import { countTokens } from './count-tokens.ts';

export interface PinnedCoreCheck {
  readonly budgetTokens: number;

  // the item that would join or stay in the core, left out of the others
  readonly itemID: string | null;
  readonly text: string;
}

// The pinned core goes into every turn, so its texts together stay under a budget.
export async function readPinnedCoreRefusal(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  check: PinnedCoreCheck,
): Promise<MemoryRefusal | null> {
  const pinned = await items.list(tx, { flag: PINNED_FLAG });

  const others = pinned.map((head) => head.item).filter((item) => item.id !== check.itemID);

  const reads = await items.readMany(tx, others);

  let usedTokens = 0;

  for (const read of reads) {
    usedTokens += read.kind === 'found' ? countTokens(read.item.body.text) : 0;
  }

  const neededTokens = usedTokens + countTokens(check.text);

  return neededTokens <= check.budgetTokens
    ? null
    : {
        code: 'PINNED_CORE_FULL',
        message: `With this item, pinned memory would hold ${neededTokens.toLocaleString('en-US')} tokens, over its limit of ${check.budgetTokens.toLocaleString('en-US')}. Unpin another item or shorten this one.`,
      };
}

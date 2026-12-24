import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { itemVersionInput } from '../../inputs/item-version-input.ts';
import type { ItemVersionInput } from '../../inputs/item-version-input.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal } from '../written-output.ts';

const forgottenOutput = z.object({
  kind: z.literal('forgotten'),
  itemID: field.id('memory.item'),

  // a damaged record hid what it links to, so something that quotes the item may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

const FORGETS_MEMORY = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

// Erases every event of the item, and every event that copies it. A damaged item can still be
// forgotten, so the owner can always clear one that will not open.
export function buildForget(
  parts: MemoryParts,
): Operation<
  MemoryScope,
  ItemVersionInput,
  z.infer<typeof forgottenOutput>,
  z.infer<typeof memoryRefusal>
> {
  return {
    description:
      'Forgets a memory item: erases every version of it and what was copied from it, and returns its ID. It cannot be undone.',
    input: itemVersionInput,
    output: forgottenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    impact: () => FORGETS_MEMORY,
    describe: () => ({ sentence: 'Forget a memory item, for good', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const lookup = await readMemoryItem(tx, parts.items, input.itemID);

      const refusal = pickItemRefusal(input.itemID, lookup, input.version, parts.ownerName);

      if (refusal !== null && refusal.code !== 'DAMAGED') {
        return refuse(refusal);
      }

      const erased = await tx.forget({ type: MEMORY_ITEM_TYPE, id: input.itemID });

      return done({
        kind: 'forgotten',
        itemID: input.itemID,
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
      } as const);
    },
  };
}

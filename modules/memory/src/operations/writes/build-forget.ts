import { done, meaning, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { itemVersionInput } from '../../inputs/item-version-input.ts';
import type { ItemVersionInput } from '../../inputs/item-version-input.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal } from '../written-output.ts';

const forgottenOutput = z.object({
  kind: z.literal('forgotten'),
  itemID: meaning.id('memory.item'),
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
    impact: () => FORGETS_MEMORY,
    describe: () => ({ sentence: 'Forget a memory item, for good', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const lookup = await readMemoryItem(tx, parts.items, input.item);

      const refusal = pickItemRefusal(input.item, lookup, input.version);

      if (refusal !== null && refusal.code !== 'DAMAGED') {
        return refuse(refusal);
      }

      await tx.forget({ type: MEMORY_ITEM_TYPE, id: input.item });

      return done({ kind: 'forgotten', itemID: input.item } as const);
    },
  };
}

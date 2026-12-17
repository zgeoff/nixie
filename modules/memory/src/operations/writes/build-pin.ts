import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { CHANGES_MEMORY, PINNED_FLAG } from '../../constants.ts';
import { pinInput } from '../../inputs/item-version-input.ts';
import type { PinInput } from '../../inputs/item-version-input.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import { readPinnedCoreRefusal } from '../../items/read-pinned-core-refusal.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { buildChangeOptions, buildWritten, pickWriteOutcome } from './pick-write-outcome.ts';

// A pinned item goes into every turn. Pinning an item that is already pinned writes nothing.
export function buildPin(
  parts: MemoryParts,
): Operation<MemoryScope, PinInput, z.infer<typeof writtenOutput>, z.infer<typeof memoryRefusal>> {
  return {
    description:
      "Pins a memory item into every turn, or unpins it, and returns its version. Use it for a fact you need in nearly every conversation, such as the owner's name. It refuses a pin when the pinned items would pass their shared size budget; unpin another item first.",
    toolName: 'memory_pin',
    input: pinInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    impact: () => CHANGES_MEMORY,
    describe: (input) => ({
      sentence: input.isPinned ? 'Pin a memory item' : 'Unpin a memory item',
      fields: [],
    }),
    sources: () => [],
    apply: async (tx, input) => {
      const lookup = await readMemoryItem(tx, parts.items, input.item);

      const stale = pickItemRefusal(input.item, lookup, input.version);

      if (stale !== null || lookup.kind !== 'found') {
        return refuse(stale ?? { code: 'NOT_FOUND', message: `no item ${input.item}` });
      }

      const item = lookup.item;

      if (item.state !== 'active') {
        return refuse({
          code: 'NOT_ACTIVE',
          message: `item ${item.shortID} is retired; restore it before you pin it`,
        });
      }

      if (item.flags.includes(PINNED_FLAG) === input.isPinned) {
        return done(buildWritten(item));
      }

      const refusal = input.isPinned
        ? await readPinnedCoreRefusal(tx, parts.items, {
            budgetTokens: parts.pinnedCoreTokens,
            itemID: item.item.id,
            text: item.body.text,
          })
        : null;

      if (refusal !== null) {
        return refuse(refusal);
      }

      const flag = { base: input.version, name: PINNED_FLAG, on: input.isPinned } as const;
      const options = buildChangeOptions(parts.isOwner(tx.action.actor));

      const flagged = await parts.items.flag(tx, item.item, flag, options);

      const pinned = pickWriteOutcome(flagged, item.shortID);

      return pinned.kind === 'refused' ? refuse(pinned.refusal) : done(buildWritten(pinned.item));
    },
  };
}

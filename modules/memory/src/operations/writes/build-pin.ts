import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import type { Versioned } from '@heynixie/versions';
import type { z } from 'zod';
import { CHANGES_MEMORY, MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { pinInput } from '../../inputs/item-version-input.ts';
import type { PinInput } from '../../inputs/item-version-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import { readPinnedCoreRefusal } from '../../items/read-pinned-core-refusal.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { buildChangeOptions, buildWritten, pickWriteOutcome } from './pick-write-outcome.ts';

// A pinned item goes into every turn. Pinning an item that is already pinned is refused.
export function buildPin(
  parts: MemoryParts,
): Operation<MemoryScope, PinInput, z.infer<typeof writtenOutput>, z.infer<typeof memoryRefusal>> {
  return {
    description:
      "Pins a memory item so it is in front of you on every turn, or unpins it. Use it for a fact you need in nearly every conversation, such as {{ owner.name }}'s name. An unpinned item stays in memory, and memory_recall still finds it. Pinned items share a limited space, so a pin is refused when there is no room; unpin another item first. A retired item can't be pinned.",
    toolName: 'memory_pin',
    input: pinInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    check: async (input, tx) => {
      const found = await readPinnable(tx, parts, input, tx.action);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...CHANGES_MEMORY,
      uses: [{ type: MEMORY_ITEM_TYPE, id: input.itemID }],
    }),
    describe: (input) => ({
      sentence: input.isPinned ? 'Pin a memory item' : 'Unpin a memory item',
      fields: [],
    }),
    sources: () => [],
    apply: async (tx, input) => {
      const found = await readPinnable(tx, parts, input, tx.action);

      if (found.kind === 'refused') {
        return found;
      }

      const item = found.item;
      const flag = { base: input.version, name: PINNED_FLAG, on: input.isPinned } as const;
      const options = buildChangeOptions(parts.isOwner(tx.action.actor));

      const flagged = await parts.items.flag(tx, item.item, flag, options);

      const pinned = pickWriteOutcome(flagged, item.shortID, parts.ownerName);

      if (pinned.kind === 'refused') {
        return refuse(pinned.refusal);
      }

      await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: item.item.id });

      return done(buildWritten(pinned.item));
    },
  };
}

type Pinnable =
  | { readonly kind: 'found'; readonly item: Versioned<StoredBody> }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

async function readPinnable(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: PinInput,
  action: ActionOrigin,
): Promise<Pinnable> {
  const lookup = await readMemoryItem(tx, parts.items, input.itemID);

  const stale = pickItemRefusal(lookup, input.version, parts.ownerName);

  if (stale !== null || lookup.kind !== 'found') {
    return refuse(
      stale ?? {
        code: 'NOT_FOUND',
        message: 'No memory item has that ID. Find it with memory_recall.',
      },
    );
  }

  const item = lookup.item;

  if (item.state !== 'active') {
    return refuse({
      code: 'NOT_ACTIVE',
      message: `Item ${item.shortID} is retired. Restore it before you pin it.`,
    });
  }

  if (item.flags.includes(PINNED_FLAG) === input.isPinned) {
    return refuse({
      code: 'UNCHANGED',
      message: `Item ${item.shortID} is ${input.isPinned ? 'pinned already' : 'not pinned'}, so nothing changed.`,
    });
  }

  const ownNotes = await readOwnNotesRefusal(tx, parts, action, [item.body.subject]);

  if (ownNotes !== null) {
    return refuse(ownNotes);
  }

  const refusal = input.isPinned
    ? await readPinnedCoreRefusal(tx, parts.items, {
        budgetTokens: parts.pinnedCoreTokens,
        itemID: item.item.id,
        text: item.body.text,
      })
    : null;

  return refusal === null ? { kind: 'found', item } : refuse(refusal);
}

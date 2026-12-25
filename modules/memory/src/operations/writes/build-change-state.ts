import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { Versioned } from '@heynixie/versions';
import type { z } from 'zod';
import { CHANGES_MEMORY, MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { itemVersionInput } from '../../inputs/item-version-input.ts';
import type { ItemVersionInput } from '../../inputs/item-version-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { pickStateRefusal } from '../../items/pick-state-refusal.ts';
import type { StateChange } from '../../items/pick-state-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import { readPinnedCoreRefusal } from '../../items/read-pinned-core-refusal.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { buildChangeOptions, buildWritten, pickWriteOutcome } from './pick-write-outcome.ts';

const descriptions: Readonly<
  Record<StateChange, { text: string; toolName: string; sentence: string }>
> = {
  retire: {
    toolName: 'memory_retire',
    sentence: 'Retire a memory item',
    text: 'Retires a memory item that stopped being true, such as an old address, so it no longer comes to mind or shows in a search. The item keeps its history, and memory_restore brings it back. When the fact still holds in a new form, use memory_edit.',
  },
  restore: {
    toolName: 'memory_restore',
    sentence: 'Restore a memory item',
    text: 'Brings a retired memory item back into use, and returns its version. Use it when a retired fact holds again. When its until has passed, change that with memory_edit first. It refuses a pinned item that no longer fits beside the other pinned ones.',
  },
};

// Retiring keeps the item for history and takes it out of search and turns; restoring brings it
// back. Neither changes the version, which only an edit moves. A restored pinned item rejoins the
// pinned core, so it must fit the budget.
export function buildChangeState(
  change: StateChange,
  parts: MemoryParts,
): Operation<
  MemoryScope,
  ItemVersionInput,
  z.infer<typeof writtenOutput>,
  z.infer<typeof memoryRefusal>
> {
  const words = descriptions[change];

  return {
    description: words.text,
    toolName: words.toolName,
    input: itemVersionInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    check: async (input, tx) => {
      const found = await readChangeable(tx, parts, change, input);

      if (found.kind === 'refused') {
        return found;
      }

      const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, [found.item.body.subject]);

      return ownNotes === null ? undefined : refuse(ownNotes);
    },
    impact: (input) => ({
      ...CHANGES_MEMORY,
      uses: [{ type: MEMORY_ITEM_TYPE, id: input.itemID }],
    }),
    describe: () => ({ sentence: words.sentence, fields: [] }),

    // An item past its end time can't come back, but it can still be retired.
    expiresAtMs: async (input, tx) => {
      if (change === 'retire') {
        return null;
      }

      const found = await readChangeable(tx, parts, change, input);

      return found.kind === 'found' ? found.item.body.untilMs : null;
    },
    sources: () => [],
    apply: async (tx, input) => {
      const found = await readChangeable(tx, parts, change, input);

      if (found.kind === 'refused') {
        return found;
      }

      const item = found.item;

      const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, [item.body.subject]);

      if (ownNotes !== null) {
        return refuse(ownNotes);
      }

      const options = buildChangeOptions(parts.isOwner(tx.action.actor));

      const result =
        change === 'retire'
          ? await parts.items.retire(tx, item.item, input.version, options)
          : await parts.items.restore(tx, item.item, input.version, options);

      const changed = pickWriteOutcome(result, item.shortID, parts.ownerName);

      if (changed.kind === 'refused') {
        return refuse(changed.refusal);
      }

      await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: item.item.id });

      return done(buildWritten(changed.item));
    },
  };
}

type Changeable =
  | { readonly kind: 'found'; readonly item: Versioned<StoredBody> }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

async function readChangeable(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  change: StateChange,
  input: ItemVersionInput,
): Promise<Changeable> {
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

  const refusal =
    pickStateRefusal(
      change,
      { shortID: item.shortID, state: item.state, untilMs: lookup.facts.until_ms },
      tx.nowMs,
    ) ??
    (change === 'restore' && item.flags.includes(PINNED_FLAG)
      ? await readPinnedCoreRefusal(tx, parts.items, {
          budgetTokens: parts.pinnedCoreTokens,
          itemID: item.item.id,
          text: item.body.text,
        })
      : null);

  return refusal === null ? { kind: 'found', item } : refuse(refusal);
}

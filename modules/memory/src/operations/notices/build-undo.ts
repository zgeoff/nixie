import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { undoInput } from '../../inputs/notices-input.ts';
import type { UndoInput } from '../../inputs/notices-input.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import {
  buildChangeImpact,
  listChangeEffects,
  readItemSubjects,
} from '../writes/build-change-impact.ts';
import { buildWritten } from '../writes/pick-write-outcome.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { pickUndoState } from './pick-undo-state.ts';
import { readItemChanges } from './read-item-changes.ts';
import { readMoveChanges } from './read-move-changes.ts';
import { writeReversal } from './write-reversal.ts';

const NAME = 'memory.undo';

const undoOutput = z.union([
  writtenOutput,
  z.object({
    kind: z.literal('moved-back'),
    items: z.int(),

    // items that changed since the move, which stay where they are
    left: z.int(),
  }),
]);

// Reverses a notice's change with a change that names it. A new item is retired; a retire, restore
// or pin flips back; an edit gets a version with the earlier text, sources and provenance. A move
// files back each item nothing changed since. A retry changes nothing.
export function buildUndo(
  parts: MemoryParts,
): Operation<MemoryScope, UndoInput, z.infer<typeof undoOutput>, z.infer<typeof memoryRefusal>> {
  return {
    description:
      "Reverses the change a memory notice names, and returns the item's version after it, or how many items a move filed back. It refuses a notice whose item changed after it.",
    input: undoInput,
    output: undoOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    effects: listChangeEffects(NAME),
    impact: async (input, tx) => {
      const itemIDs = await readNoticeItems(tx, input.notice);
      const subjects = await readItemSubjects(tx, itemIDs);

      return buildChangeImpact(NAME, subjects, []);
    },
    describe: () => ({ sentence: 'Undo a change to memory', fields: [] }),
    apply: async (tx, input) => {
      const itemIDs = await readNoticeItems(tx, input.notice);
      const refusal = await readUndoRefusal(tx, parts, tx.action, itemIDs);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const moved = await readMoveChanges(tx, input.notice);

      if (moved.length > 0) {
        const backs = moved.filter((change) => change.isLatest);
        let backCount = 0;

        for (const change of backs) {
          const lookup = await readMemoryItem(tx, parts.items, change.itemID);

          const back =
            lookup.kind === 'found'
              ? await writeReversal(tx, parts, { found: lookup, changeID: change.changeID })
              : null;

          if (back?.kind === 'refused') {
            return refuse(back.refusal);
          }

          backCount += back === null ? 0 : 1;

          await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: change.itemID });
        }

        const undone = moved.filter((change) => change.isUndone).length;

        return done({
          kind: 'moved-back',
          items: backCount,
          left: moved.length - backCount - undone,
        } as const);
      }

      const [itemID = ''] = itemIDs;

      const lookup = await readMemoryItem(tx, parts.items, itemID);
      const changes = await readItemChanges(tx, itemID);

      if (lookup.kind !== 'found') {
        return refuse({
          kind: 'not-found',
          message: 'No notice has that ID.',
        });
      }

      const state = pickUndoState(input.notice, changes);

      if (state === 'undone') {
        return done(buildWritten(lookup.item, lookup.facts.words_version));
      }

      if (state === 'changed-since') {
        return refuse({
          kind: 'stale',
          message: `Item ${lookup.item.shortID} changed after the notice, so nothing was undone. Change the item itself instead.`,
        });
      }

      const undone = await writeReversal(tx, parts, { found: lookup, changeID: input.notice });

      if (undone.kind === 'refused') {
        return refuse(undone.refusal);
      }

      await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: itemID });

      return done(buildWritten(undone.item, undone.wordsVersion));
    },
  };
}

// The items that a notice is about: one, or each that a move filed elsewhere.
async function readNoticeItems(
  tx: ReadTx<MemoryScope>,
  notice: string,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('memory_changes')
    .select('item_id')
    .where('made_by', '=', 'assistant')
    .where((eb) => eb.or([eb('change_id', '=', notice), eb('move_id', '=', notice)]))
    .execute();

  return rows.map((row) => row.item_id);
}

async function readUndoRefusal(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  action: ActionOrigin,
  itemIDs: readonly string[],
): Promise<MemoryRefusal | null> {
  const subjects = await readItemSubjects(tx, itemIDs);

  return readOwnNotesRefusal(tx, parts, action, subjects);
}

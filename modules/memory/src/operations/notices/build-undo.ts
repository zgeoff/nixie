import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { requireReach } from '@heynixie/versions';
import type { Reach } from '@heynixie/versions';
import type { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { undoInput } from '../../inputs/notices-input.ts';
import type { UndoInput } from '../../inputs/notices-input.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import type { MemoryScope, MemorySubject } from '../../types.ts';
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
import { writeReversal } from './write-reversal.ts';

const NAME = 'memory.undo';

// Reverses a notice's change with a change that names it. A new item is retired; a retire or restore
// flips back; an edit gets a version with the earlier text, sources and provenance. A move has
// no undo. A retry changes nothing.
export function buildUndo(
  parts: MemoryParts,
): Operation<MemoryScope, UndoInput, z.infer<typeof writtenOutput>, z.infer<typeof memoryRefusal>> {
  return {
    description:
      "Reverses the change a memory notice names, and returns the item's version after it. It refuses a notice whose item changed after it, and a notice of a move.",
    input: undoInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    effects: listChangeEffects(NAME),
    impact: async (input, tx) => {
      const itemID = await readNoticeItem(tx, input.notice);
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);

      const subjects =
        itemID === null
          ? []
          : await readTouchedSubjects(tx, parts, { itemID, notice: input.notice, reach });

      return buildChangeImpact(NAME, subjects, []);
    },
    describe: () => ({ sentence: 'Undo a change to memory', fields: [] }),
    apply: async (tx, input) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const itemID = await readNoticeItem(tx, input.notice);

      const lookup = itemID === null ? null : await readMemoryItem(tx, parts, itemID, reach);

      if (itemID === null || lookup?.kind !== 'found') {
        return refuse({ kind: 'not-found', message: 'No notice that can be undone has that ID.' });
      }

      const subjects = await readTouchedSubjects(tx, parts, {
        itemID,
        notice: input.notice,
        reach,
      });

      const refusal = await readOwnNotesRefusal(tx, parts, tx.action, subjects);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const changes = await readItemChanges(tx, itemID);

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

// The item that a notice is about, or null for a move and for a notice that nixie never gave.
async function readNoticeItem(tx: ReadTx<MemoryScope>, notice: string): Promise<string | null> {
  const row = await tx.db
    .selectFrom('memory_changes')
    .select('item_id')
    .where('made_by', '=', 'assistant')
    .where('change_id', '=', notice)
    .where('move_id', 'is', null)
    .executeTakeFirst();

  return row?.item_id ?? null;
}

// The subject that the item has now, and the one that the undo of an edit gives it back. Every other
// undo keeps the item's version, and so its subject. It opens no words, as the impact can't.
interface Touched {
  readonly itemID: string;
  readonly notice: string;
  readonly reach: Reach;
}

async function readTouchedSubjects(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  touched: Touched,
): Promise<readonly MemorySubject[]> {
  const itemID = touched.itemID;
  const notice = touched.notice;

  const now = await readItemSubjects(tx, parts, [itemID], touched.reach);

  if (now.length === 0) {
    return [];
  }

  const earlier = await tx.db
    .selectFrom('memory_item_changes as change')
    .innerJoin('memory_facts as facts', 'facts.item_id', 'change.item_id')
    .select('facts.subject')
    .where('change.change_id', '=', notice)
    .where('change.kind', '=', 'edit')
    .where((eb) => eb('facts.version', '=', eb('change.version', '-', 1)))
    .execute();

  return [...now, ...earlier.map((row) => row.subject)];
}

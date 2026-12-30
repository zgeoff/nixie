import type { Effect, Impact, ReadTx, SubjectRef } from '@heynixie/kernel';
import type { Reach } from '@heynixie/versions';
import { CHANGES_MEMORY, SUBJECT_EFFECTS } from '../../constants.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import type { MemoryScope, MemorySubject } from '../../types.ts';
import type { MemoryParts } from '../types.ts';

// The effects that an operation which changes facts declares: its own name, and one for each subject.
export function listChangeEffects(operation: Effect): readonly Effect[] {
  return [operation, ...Object.values(SUBJECT_EFFECTS)];
}

export function buildChangeImpact(
  operation: Effect,
  subjects: readonly MemorySubject[],
  uses: readonly SubjectRef[],
): Impact {
  return {
    ...CHANGES_MEMORY,
    effects: [operation, ...new Set(subjects.map((subject) => SUBJECT_EFFECTS[subject]))],
    uses,
  };
}

// The subject of each item that is there and within reach, as its current version holds it. It opens
// no words, because the kernel reads the impact at every check of an action.
export async function readItemSubjects(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'agents'>,
  itemIDs: readonly string[],
  reach: Reach,
): Promise<readonly MemorySubject[]> {
  const held = await readHeldMemory(tx, parts, { reach, itemIDs });

  const rows = await tx.db
    .selectFrom('memory_facts as facts')
    .innerJoin('memory_item_items as item', (join) =>
      join.onRef('item.item_id', '=', 'facts.item_id').onRef('item.version', '=', 'facts.version'),
    )
    .select('facts.subject')
    .distinct()
    .where('facts.item_id', 'in', [...held.keys()])
    .execute();

  return rows.map((row) => row.subject);
}

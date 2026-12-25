import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { MemoryScope, UndoState } from '../../types.ts';
import { readMoveChanges } from './read-move-changes.ts';
import type { MoveTopics } from './read-move-topics.ts';

export const movedNotice = z.object({
  // the ID of the move's action, which memory.undo takes
  noticeID: z.string(),
  seq: z.int(),
  atMs: field.time(),
  actorID: z.string(),
  change: z.literal('moved'),
  items: z.int(),

  // the topics, or null once the words of the move are gone
  topics: z.object({ from: z.string().nullable(), to: z.string() }).nullable(),
  undo: z.enum(['available', 'undone', 'changed-since']),
});

export async function readMoveNotice(
  tx: ReadTx<MemoryScope>,
  moveID: string,
  topics: MoveTopics | null,
): Promise<z.infer<typeof movedNotice> | null> {
  const changes = await readMoveChanges(tx, moveID);

  const last = changes.at(-1);

  return last === undefined
    ? null
    : {
        noticeID: moveID,
        seq: last.seq,
        atMs: last.atMs,
        actorID: last.actorID,
        change: 'moved',
        items: changes.length,
        topics: topics === null ? null : { ...topics },
        undo: pickMoveUndo(changes),
      };
}

interface MoveChange {
  readonly isLatest: boolean;
  readonly isUndone: boolean;
}

// A move can be undone while any item is still as it left it.
function pickMoveUndo(changes: readonly MoveChange[]): UndoState {
  if (changes.some((change) => change.isLatest)) {
    return 'available';
  }

  return changes.some((change) => change.isUndone) ? 'undone' : 'changed-since';
}

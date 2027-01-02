import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { MemoryScope } from '../../types.ts';
import type { MoveTopics } from './read-move-topics.ts';

export const movedNotice = z.object({
  // the ID of the move's action. A move has no undo, so memory.undo refuses it
  noticeID: z.string(),
  actionID: z.string(),
  seq: z.int(),
  atMs: field.time(),
  actorID: z.string(),

  // the thread that made the move, or null for a move from outside any thread
  threadID: z.string().nullable(),
  change: z.literal('moved'),
  items: z.int(),

  // the topics, or null once the words of the move are gone
  topics: z.object({ from: z.string().nullable(), to: z.string() }).nullable(),
});

export interface MoveRow {
  readonly moveID: string;
  readonly threadID: string | null;
  readonly topics: MoveTopics | null;

  // the items within the reader's reach, which alone are counted
  readonly held: ReadonlyMap<string, unknown>;
}

export async function readMoveNotice(
  tx: ReadTx<MemoryScope>,
  row: MoveRow,
): Promise<z.infer<typeof movedNotice> | null> {
  const moved = await tx.db
    .selectFrom('memory_changes as moved')
    .innerJoin('memory_item_changes as change', 'change.change_id', 'moved.change_id')
    .select(['moved.item_id', 'change.seq', 'change.at_ms', 'change.actor_id'])
    .where('moved.move_id', '=', row.moveID)
    .orderBy('change.seq')
    .execute();

  const changes = moved.filter((change) => row.held.has(change.item_id));
  const last = changes.at(-1);

  return last === undefined
    ? null
    : {
        noticeID: row.moveID,
        actionID: row.moveID,
        seq: last.seq,
        atMs: last.at_ms,
        actorID: last.actor_id,
        threadID: row.threadID,
        change: 'moved',
        items: changes.length,
        topics: row.topics === null ? null : { ...row.topics },
      };
}

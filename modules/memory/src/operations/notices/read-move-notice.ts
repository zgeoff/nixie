import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { MemoryScope } from '../../types.ts';
import type { MoveTopics } from './read-move-topics.ts';

export const movedNotice = z.object({
  // the ID of the move's action. A move has no undo, so memory.undo refuses it
  noticeID: z.string(),
  seq: z.int(),
  atMs: field.time(),
  actorID: z.string(),
  change: z.literal('moved'),
  items: z.int(),

  // the topics, or null once the words of the move are gone
  topics: z.object({ from: z.string().nullable(), to: z.string() }).nullable(),
});

export async function readMoveNotice(
  tx: ReadTx<MemoryScope>,
  moveID: string,
  topics: MoveTopics | null,
): Promise<z.infer<typeof movedNotice> | null> {
  const changes = await tx.db
    .selectFrom('memory_changes as moved')
    .innerJoin('memory_item_changes as change', 'change.change_id', 'moved.change_id')
    .select(['change.seq', 'change.at_ms', 'change.actor_id'])
    .where('moved.move_id', '=', moveID)
    .orderBy('change.seq')
    .execute();

  const last = changes.at(-1);

  return last === undefined
    ? null
    : {
        noticeID: moveID,
        seq: last.seq,
        atMs: last.at_ms,
        actorID: last.actor_id,
        change: 'moved',
        items: changes.length,
        topics: topics === null ? null : { ...topics },
      };
}

import type { ReadTx } from '@heynixie/kernel';
import type { ConversationScope } from '../types.ts';

// A forgotten message still counts: forgetting erases the words, not the time the actor spoke.
export async function readLastMessageAtMs(
  tx: ReadTx<ConversationScope>,
  actorID: string,
): Promise<number | null> {
  const newest = await tx.db
    .selectFrom('conversation_messages')
    .select((select) => select.fn.max('at_ms').as('at_ms'))
    .where('author_kind', '=', 'actor')
    .where('author', '=', actorID)
    .executeTakeFirst();

  return newest?.at_ms ?? null;
}

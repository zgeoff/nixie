import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { ChatScope } from '../chat/types.ts';
import { schemas } from './schemas.ts';

export interface LastUserPost {
  readonly seq: number;

  // null for a post from before nixie kept its action
  readonly actionID: string | null;
}

// The newest message the user wrote in any thread, or null for none.
export async function readLastUserPost(tx: ReadTx<ChatScope>): Promise<LastUserPost | null> {
  const row = await tx.db
    .selectFrom('conversation_messages')
    .select(['seq', 'metadata'])
    .where(sql`json_extract(metadata, '$.author.kind')`, '=', 'user')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const metadata = schemas.storedMetadata.parse(JSON.parse(row.metadata));

  return { seq: row.seq, actionID: metadata.sourceActionID };
}

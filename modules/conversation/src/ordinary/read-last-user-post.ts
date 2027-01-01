import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { ChatScope } from '../chat/types.ts';
import { schemas } from './schemas.ts';

export interface LastUserPost {
  readonly seq: number;
  readonly atMs: number;
  readonly actionID: string | null;
}

// A schedule posts its message as the user's too, so it doesn't count.
export async function readLastUserPost(tx: ReadTx<ChatScope>): Promise<LastUserPost | null> {
  const row = await tx.db
    .selectFrom('conversation_messages')
    .select(['seq', 'at_ms', 'metadata'])
    .where(sql`json_extract(metadata, '$.author.kind')`, '=', 'user')
    .where(sql`json_extract(metadata, '$.scheduleID')`, 'is', null)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const metadata = schemas.messageMetadata.parse(JSON.parse(row.metadata));

  return { seq: row.seq, atMs: row.at_ms, actionID: metadata.sourceActionID };
}

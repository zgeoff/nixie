import type { ReadTx } from '@heynixie/kernel';
import type { CodingScope, SessionRow } from '../types.ts';

export async function readSession(
  tx: ReadTx<CodingScope>,
  sessionID: string,
): Promise<SessionRow | null> {
  const row = await tx.db
    .selectFrom('coding_sessions')
    .selectAll()
    .where('session_id', '=', sessionID)
    .executeTakeFirst();

  return row ?? null;
}

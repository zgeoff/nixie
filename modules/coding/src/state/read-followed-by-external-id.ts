import type { ReadTx } from '@heynixie/kernel';
import type { CodingScope, SessionRow } from '../types.ts';

export async function readFollowedByExternalID(
  tx: ReadTx<CodingScope>,
  externalID: string,
): Promise<SessionRow | null> {
  const row = await tx.db
    .selectFrom('coding_sessions')
    .selectAll()
    .where('external_id', '=', externalID)
    .where('is_followed', '=', 1)
    .executeTakeFirst();

  return row ?? null;
}

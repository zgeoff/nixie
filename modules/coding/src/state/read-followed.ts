import type { ReadTx } from '@heynixie/kernel';
import type { CodingScope, SessionRow } from '../types.ts';

// The sessions that nixie follows, in the order it began to.
export function readFollowed(tx: ReadTx<CodingScope>): Promise<readonly SessionRow[]> {
  return tx.db
    .selectFrom('coding_sessions')
    .selectAll()
    .where('is_followed', '=', 1)
    .orderBy('since_ms')
    .orderBy('session_id')
    .execute();
}

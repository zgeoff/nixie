import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';

export interface HeldLegacyStart {
  readonly waitID: string;
  readonly reason: string;
}

export function readHeldLegacyStarts(tx: ReadTx<ChatScope>): Promise<readonly HeldLegacyStart[]> {
  return tx.db
    .selectFrom('conversation_held_legacy_starts')
    .select(['wait_id as waitID', 'reason'])
    .orderBy('wait_id')
    .execute();
}

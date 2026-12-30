import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import type { HeldLegacyStart } from './types.ts';

export function readHeldLegacyStarts(tx: ReadTx<ChatScope>): Promise<readonly HeldLegacyStart[]> {
  return tx.db
    .selectFrom('conversation_held_legacy_starts')
    .select(['wait_id as waitID', 'reason'])
    .orderBy('wait_id')
    .execute();
}

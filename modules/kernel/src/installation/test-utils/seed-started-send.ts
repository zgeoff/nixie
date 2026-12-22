import type { WriteTransaction } from '@heynixie/storage';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';

// A send whose attempt started before the process died, with no outcome. The kernel writes such a
// row only from its own events, which only an import could bring onto a staged store.
export async function seedStartedSend(
  tx: WriteTransaction,
  sendID: string,
  operation: string,
): Promise<void> {
  await KERNEL_OWNER.toTables(tx)
    .insertInto('kernel_sends')
    .values({
      send_id: sendID,
      action_id: `action-of-${sendID}`,
      operation,
      state: 'attempting',
      queued_at_ms: 0,
      attempts: 1,
      refused_count: 0,
      asked_count: 0,
      unknown_streak: 0,
      key_first_attempt_at_ms: 0,
      last_attempt_at_ms: 0,
      asked_at_ms: null,
      next_attempt_at_ms: null,
      answered_at_ms: null,
      held_by: null,
      owner_retry_at_ms: null,
      committed_event_id: `event-of-${sendID}`,
      retry: null,
      found_missing: 0,
      outcome_event_id: null,
      given_event_id: null,
    })
    .execute();
}

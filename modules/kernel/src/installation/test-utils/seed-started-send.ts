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
      retry: '{"kind":"never"}',
      may_have_gone: 0,
      send_key: null,
      refused_keys: 0,
      is_restored: 0,
      when_unknown: 'ask',
      brought_by: null,
      failed_looks: 0,
      unknown_reason: null,
      found_digest: null,
      last_seq: 0,
      outcome_event_id: null,
      given_event_id: null,
      asked_midway_at_ms: null,
    })
    .execute();
}

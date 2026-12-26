import type { ActionRecord } from '../../../system/activity/types.ts';

// The sends that wait in the queue, which a stop calls off.
export function collectQueuedSendIDs(records: readonly ActionRecord[]): readonly string[] {
  return records.flatMap((record) =>
    record.sends
      .filter((send) => send.outcome === 'pending' && send.state === 'queued')
      .map((send) => send.sendID),
  );
}

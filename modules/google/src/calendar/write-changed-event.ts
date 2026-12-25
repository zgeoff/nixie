import type { WriteTx } from '@heynixie/kernel';
import type { AccountID, GoogleScope } from '../types.ts';
import type { ChangedOutput } from './changed-output.ts';
import { eventID } from './shown-event.ts';
import type { ChangedEvent } from './to-changed-event.ts';
import { writeSeenEvent } from './write-seen-event.ts';

// Keeps the event as the change left it, so the next change starts from there.
export async function writeChangedEvent(
  tx: WriteTx<GoogleScope>,
  accountID: AccountID,
  changed: ChangedEvent,
  keepSeenMs: number,
): Promise<ChangedOutput> {
  const id = await writeSeenEvent(
    tx,
    { accountID, version: changed.version, facts: changed.facts },
    keepSeenMs,
  );

  return { accountID, eventID: eventID.parse(id), link: changed.link };
}

import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import type { StagedRecord, V1CodeSend } from '../types.ts';
import { pickGoneKind } from './pick-gone-kind.ts';

// Whether the staged history still holds the record of each v1 send, by its sequence, or why it is
// gone. Throws when the history lacks the record, which only damage leaves.
export async function readStagedSends(
  tx: ReadTransaction,
  log: EventLog,
  sends: readonly V1CodeSend[],
  eventIDOf: (sequence: number) => string,
): Promise<ReadonlyMap<number, StagedRecord>> {
  const staged = new Map<number, StagedRecord>();

  for (const send of sends) {
    const eventID = eventIDOf(send.sequence);

    const payload = await log.readPayload(tx, eventID);

    if (payload.kind === 'erased') {
      const envelope = await log.readEnvelope(tx, eventID);

      staged.set(send.sequence, pickGoneKind(payload.erasedAtMs, envelope?.clear ?? {}));
      continue;
    }

    if (payload.kind !== 'present') {
      throw new Error(
        `the history event of the v1 send at record ${String(send.sequence)} reads as ${payload.kind}`,
      );
    }

    staged.set(send.sequence, 'present');
  }

  return staged;
}

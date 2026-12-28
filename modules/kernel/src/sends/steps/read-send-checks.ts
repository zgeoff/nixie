import { isDamagedRecord } from '@heynixie/events';
import { parseOrNull } from '../../act/parse-or-null.ts';
import { readIntactEnvelopes } from '../../act/read-intact-envelopes.ts';
import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { EventEnvelope, EventLog } from '../../core-tier/types.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import type { ProbeCheck } from '../../types.ts';
import { parseSendClear } from '../parse-send-clear.ts';

// Keep intact probes in order even if another record is damaged.
export async function readSendChecks(
  ktx: Pick<KernelReadTx, 'tx'>,
  log: EventLog,
  sendID: string,
): Promise<readonly ProbeCheck[]> {
  const events = await readSendEvents(ktx, log, sendID);

  return events.flatMap((event) => {
    const probed =
      event.kind === 'kernel.send-probed'
        ? parseOrNull(() => parseSendClear('kernel.send-probed', event.clear))
        : null;

    return probed === null ? [] : [{ found: probed.found, atMs: event.atMs }];
  });
}

async function readSendEvents(
  ktx: Pick<KernelReadTx, 'tx'>,
  log: EventLog,
  sendID: string,
): Promise<readonly EventEnvelope[]> {
  const send = { type: 'kernel.send', id: sendID };

  try {
    return await readSubjectEvents(log, ktx.tx, send);
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
  }

  // The stored rows name the events, because one that is damaged fails a page of envelopes.
  const own = await log.readPresent(ktx.tx, send);
  const read = await readIntactEnvelopes(log, ktx.tx, own);

  return read.envelopes.toSorted((left, right) => left.seq - right.seq);
}

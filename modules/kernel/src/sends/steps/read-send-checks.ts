import { isDamagedRecord } from '@heynixie/events';
import { parseOrNull } from '../../act/parse-or-null.ts';
import { readIntactEnvelopes } from '../../act/read-intact-envelopes.ts';
import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { EventEnvelope, EventLog } from '../../core-tier/types.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import type { ProbeCheck } from '../../types.ts';
import { parseSendClear } from '../parse-send-clear.ts';
import type { UnknownReason } from '../types.ts';

export interface SendChecks {
  // Why the send was last given up on, or null when it never was.
  readonly why: UnknownReason | null;

  // Each probe and what it found, oldest first.
  readonly probes: readonly ProbeCheck[];
}

// Leaves out a check whose record is damaged, so it stops neither a forget that asks about the send
// again nor the list of questions.
export async function readSendChecks(
  ktx: Pick<KernelReadTx, 'tx'>,
  log: EventLog,
  sendID: string,
): Promise<SendChecks> {
  const events = await readSendEvents(ktx, log, sendID);

  const probes = events.flatMap((event) => {
    const probed =
      event.kind === 'kernel.send-probed'
        ? parseOrNull(() => parseSendClear('kernel.send-probed', event.clear))
        : null;

    return probed === null ? [] : [{ found: probed.found, atMs: event.atMs }];
  });

  const reasons = events.flatMap((event) => {
    const unknown =
      event.kind === 'kernel.send-unknown'
        ? parseOrNull(() => parseSendClear('kernel.send-unknown', event.clear))
        : null;

    return unknown === null ? [] : [unknown.reason];
  });

  return { why: reasons.findLast((reason) => reason !== null) ?? null, probes };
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
  const traced = await log.traceCopies(ktx.tx, [send]);

  const own = traced.events
    .filter((event) => event.subject.type === send.type && event.subject.id === send.id)
    .map((event) => event.eventID);

  const read = await readIntactEnvelopes(log, ktx.tx, own);

  return read.envelopes.toSorted((left, right) => left.seq - right.seq);
}

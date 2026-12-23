import { readIntactEnvelopes } from '../../act/read-intact-envelopes.ts';
import type { EventLog } from '../../core-tier/types.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import type { ProbeCheck } from '../../types.ts';
import { sendClearSchemas } from '../sends-projection.ts';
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
  const send = { type: 'kernel.send', id: sendID };

  // The stored rows name the events, because a page of envelopes fails on one that is damaged.
  const traced = await log.traceCopies(ktx.tx, [send]);

  const read = await readIntactEnvelopes(
    log,
    ktx.tx,
    traced.events
      .filter((event) => event.subject.type === send.type && event.subject.id === send.id)
      .map((event) => event.eventID),
  );

  const events = read.envelopes.toSorted((left, right) => left.seq - right.seq);

  const probes = events.flatMap((event) => {
    const probed =
      event.kind === 'kernel.send-probed'
        ? sendClearSchemas[event.kind].safeParse(event.clear)
        : null;

    return probed?.success === true ? [{ found: probed.data.found, atMs: event.atMs }] : [];
  });

  const reasons = events.flatMap((event) => {
    const unknown =
      event.kind === 'kernel.send-unknown'
        ? sendClearSchemas[event.kind].safeParse(event.clear)
        : null;

    return unknown?.success === true ? [unknown.data.reason] : [];
  });

  return { why: reasons.findLast((reason) => reason !== null) ?? null, probes };
}

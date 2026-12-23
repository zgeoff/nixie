import { parseStored } from '@heynixie/events';
import { readSubjectEvents } from '../../act/read-subject-events.ts';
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

export async function readSendChecks(
  ktx: Pick<KernelReadTx, 'tx'>,
  log: EventLog,
  sendID: string,
): Promise<SendChecks> {
  const events = await readSubjectEvents(log, ktx.tx, { type: 'kernel.send', id: sendID });

  const probes = events
    .filter((event) => event.kind === 'kernel.send-probed')
    .map((event) => ({
      found: parseStored(event.kind, sendClearSchemas['kernel.send-probed'], event.clear).found,
      atMs: event.atMs,
    }));

  const reasons = events
    .filter((event) => event.kind === 'kernel.send-unknown')
    .map(
      (event) =>
        parseStored(event.kind, sendClearSchemas['kernel.send-unknown'], event.clear).reason,
    );

  return { why: reasons.findLast((reason) => reason !== null) ?? null, probes };
}

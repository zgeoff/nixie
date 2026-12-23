import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { EventLog } from '../../core-tier/types.ts';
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

export async function readSendChecks(
  ktx: Pick<KernelReadTx, 'tx'>,
  log: EventLog,
  sendID: string,
): Promise<SendChecks> {
  const events = await readSubjectEvents(log, ktx.tx, { type: 'kernel.send', id: sendID });

  const probes = events
    .filter((event) => event.kind === 'kernel.send-probed')
    .map((event) => ({
      found: parseSendClear('kernel.send-probed', event.clear).found,
      atMs: event.atMs,
    }));

  const reasons = events
    .filter((event) => event.kind === 'kernel.send-unknown')
    .map((event) => parseSendClear('kernel.send-unknown', event.clear).reason);

  return { why: reasons.findLast((reason) => reason !== null) ?? null, probes };
}

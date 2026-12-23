import { parseStored } from '@heynixie/events';
import { pick } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { PayloadRead } from '../../core-tier/types.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import type { Outcome } from '../../types.ts';
import { sendClearSchemas } from '../sends-projection.ts';
import { readSendRow } from '../steps/read-send-row.ts';
import type { SendsDeps } from '../types.ts';

// The outcome of a send that has ended, or unknown while it waits on the owner; null while the kernel
// still works on it.
export async function readSettledOutcome(
  ktx: KernelReadTx,
  deps: SendsDeps,
  sendID: string,
): Promise<Outcome<unknown> | null> {
  const row = await readSendRow(ktx, sendID);

  if (row === undefined) {
    return null;
  }

  if (row.state === 'unknown' && row.next_attempt_at_ms === null) {
    return { kind: 'unknown', attempts: row.attempts };
  }

  if (row.outcome_event_id === null) {
    return null;
  }

  const eventID = row.outcome_event_id;

  const envelope = await deps.context.log.readEnvelope(ktx.tx, eventID);
  const payload = await deps.context.log.readPayload(ktx.tx, eventID);

  const clear = parseStored(
    'kernel.send-outcome',
    sendClearSchemas['kernel.send-outcome'],
    envelope?.clear,
  );

  return match<typeof clear, Outcome<unknown>>(clear)
    .with({ kind: 'done' }, (done) => ({
      kind: 'done',
      sent: payload.kind === 'present' ? (payload.payload['sent'] ?? null) : null,
      confirmedBy: done.confirmedBy,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'failed',
      reason: pickFailedReason(payload),
      ...pick(failed, ['tooLate', 'mayHaveGone']),
    }))
    .with({ kind: 'abandoned' }, (abandoned) => ({
      kind: 'abandoned',
      by: abandoned.by ?? 'owner',
      ...(abandoned.mayHaveGone === true ? { mayHaveGone: true } : {}),
    }))
    .exhaustive();
}

// The reason is sealed in the outcome's payload; once a forget erases it, only "failed" is left.
function pickFailedReason(payload: PayloadRead): string {
  const reason = payload.kind === 'present' ? payload.payload['reason'] : undefined;

  return typeof reason === 'string' ? reason : 'failed';
}

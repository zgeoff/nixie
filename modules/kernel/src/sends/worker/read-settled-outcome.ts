import { pick } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { parseOrNull } from '../../act/parse-or-null.ts';
import type { PayloadRead } from '../../core-tier/types.ts';
import type { KernelReadTx } from '../../kernel-parts.ts';
import type { Outcome } from '../../types.ts';
import { parseSendClear } from '../parse-send-clear.ts';
import { parseSendPayload } from '../parse-send-payload.ts';
import type { SendPayloads } from '../parse-send-payload.ts';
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
  const read = await deps.context.log.readPayload(ktx.tx, eventID);

  const payload = parseOutcomePayload(read);
  const clear = parseSendClear('kernel.send-outcome', envelope?.clear);

  return match<typeof clear, Outcome<unknown>>(clear)
    .with({ kind: 'done' }, (done) => ({
      kind: 'done',
      sent: payload?.sent ?? null,
      confirmedBy: done.confirmedBy,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'failed',
      reason: payload?.reason ?? 'failed',
      ...pick(failed, ['tooLate', 'mayHaveGone']),
    }))
    .with({ kind: 'abandoned' }, (abandoned) => ({
      kind: 'abandoned',
      by: abandoned.by ?? 'owner',
      ...(abandoned.mayHaveGone === true ? { mayHaveGone: true } : {}),
    }))
    .exhaustive();
}

// What was sent and why it failed are sealed. Once a forget erases them, or when they are damaged, only
// how the send ended is left.
function parseOutcomePayload(read: PayloadRead): SendPayloads['kernel.send-outcome'] | null {
  return read.kind === 'present'
    ? parseOrNull(() => parseSendPayload('kernel.send-outcome', read.payload))
    : null;
}

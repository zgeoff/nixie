import { match } from 'ts-pattern';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ProbeResult } from '../../types.ts';
import { pickProbeStep } from '../decide/pick-probe-step.ts';
import type { SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import { writeSendOutcome } from './write-send-outcome.ts';
import { writeOwnerQuestion } from './write-send-unknown.ts';

export async function writeProbeResult(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  sendID: string,
  found: ProbeResult<unknown>,
): Promise<void> {
  const row = await readSendRow(ktx, sendID);

  if (row?.state !== 'unknown' || row.next_attempt_at_ms === null) {
    return;
  }

  await ktx.append({
    kind: 'kernel.send-probed',
    subject: { type: 'kernel.send', id: sendID },
    clear: { found: found.kind },
  });

  const send = deps.context.operations.get(row.operation)?.operation.send;

  if (send === undefined) {
    await writeOwnerQuestion(ktx, deps, row);

    return;
  }

  await match(pickProbeStep(found, { retry: send.retry, attempts: row.attempts, nowMs: ktx.nowMs }))
    .with({ kind: 'done' }, (done) =>
      writeSendOutcome(ktx, deps, row, { kind: 'done', sent: done.sent, confirmedBy: 'probe' }),
    )
    .with({ kind: 'retry' }, async (retry) => {
      await ktx.append({
        kind: 'kernel.send-retry-scheduled',
        subject: { type: 'kernel.send', id: sendID },
        clear: { nextAtMs: retry.atMs, isRefusal: false },
      });

      ktx.afterCommit(deps.wake);
    })
    .with({ kind: 'ask' }, () => writeOwnerQuestion(ktx, deps, row))
    .exhaustive();
}

import { match } from 'ts-pattern';
import type { InstalledOperation, KernelWriteTx } from '../../kernel-parts.ts';
import { pickAttemptStep } from '../decide/pick-attempt-step.ts';
import type { AttemptResult, SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import { writeSendHeld } from './write-send-held.ts';
import { writeSendOutcome } from './write-send-outcome.ts';
import { writeSendUnknown } from './write-send-unknown.ts';

// The outcome transaction of one attempt. A send that has moved on since its claim, such as one the
// start sweep already marked unknown, keeps its state.
export interface AttemptEnded {
  readonly sendID: string;
  readonly attempt: number;
  readonly result: AttemptResult<unknown>;

  // As it was when the attempt began, so one that went or changed meanwhile still records its answer.
  readonly installed: InstalledOperation;
}

export async function writeAttemptResult(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  ended: AttemptEnded,
): Promise<void> {
  const row = await readSendRow(ktx, ended.sendID);

  if (row?.state !== 'attempting' || row.attempts !== ended.attempt) {
    return;
  }

  const ending = { ...row, installed: ended.installed };

  await match(pickAttemptStep(ended.result, { attempt: ended.attempt, nowMs: ktx.nowMs }))
    .with({ kind: 'done' }, (done) =>
      writeSendOutcome(ktx, deps, ending, { kind: 'done', sent: done.sent, confirmedBy: null }),
    )
    .with({ kind: 'failed' }, (failed) =>
      writeSendOutcome(ktx, deps, ending, { kind: 'failed', reason: failed.reason }),
    )
    .with({ kind: 'retry' }, async (retry) => {
      await ktx.append({
        kind: 'kernel.send-retry-scheduled',
        subject: { type: 'kernel.send', id: ended.sendID },
        clear: { nextAtMs: retry.atMs, isRefusal: true },
      });

      ktx.afterCommit(deps.wake);
    })
    .with({ kind: 'ask' }, (ask) =>
      writeSendHeld(ktx, deps, row, {
        attempt: ended.attempt,
        isRefusal: true,
        reason: { text: ask.reason, credits: [] },
        expiresAtMs: null,
        ask: ask.ask,
      }),
    )
    .with({ kind: 'unknown' }, () => writeSendUnknown(ktx, deps, row))
    .exhaustive();
}

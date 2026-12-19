import { match } from 'ts-pattern';
import type { InstalledOperation, KernelWriteTx } from '../../kernel-parts.ts';
import { countScheduledTries } from '../count-scheduled-tries.ts';
import { pickAttemptStep } from '../decide/pick-attempt-step.ts';
import type { AttemptResult, SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import { writeSendHeld } from './write-send-held.ts';
import { writeAttemptOutcome } from './write-send-outcome.ts';
import { writeSendUnknown, writeUnknownForOwner } from './write-send-unknown.ts';

// The outcome transaction of one attempt. A send that has moved on since its claim, such as one the
// start sweep already marked unknown, keeps its state.
export interface AttemptEnded {
  readonly sendID: string;
  readonly attempt: number;

  // The operation as the attempt began, so its answer is recorded even if the operation has gone.
  readonly installed: InstalledOperation;
  readonly result: AttemptResult<unknown>;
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

  // The row counts this attempt among its attempts, and none of its refusals yet.
  const step = pickAttemptStep(ended.result, {
    attempt: countScheduledTries(row),
    earlierRefusals: row.refused_count - row.asked_count,
    hasOnlyEarlierRefusals: row.refused_count === row.attempts - 1,
    nowMs: ktx.nowMs,
  });

  await match(step)
    .with({ kind: 'done' }, (done) =>
      writeAttemptOutcome(ktx, deps, row, {
        outcome: { kind: 'done', sent: done.sent, confirmedBy: null },
        began: ended.installed,
      }),
    )
    .with({ kind: 'failed' }, (failed) =>
      writeAttemptOutcome(ktx, deps, row, {
        outcome: { kind: 'failed', reason: failed.reason },
        began: ended.installed,
      }),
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
        kind: 'asked',
        attempt: ended.attempt,
        sentence: ask.sentence,
        fields: ask.fields,
      }),
    )
    .with({ kind: 'unknown' }, () => writeSendUnknown(ktx, deps, row))
    .with({ kind: 'ask-refused' }, (refused) =>
      writeSendHeld(ktx, deps, row, {
        kind: 'refused',
        attempt: ended.attempt,
        refusals: refused.refusals,
        refusal: refused.refusal,
      }),
    )
    .with({ kind: 'ask-unknown' }, (unknown) =>
      writeUnknownForOwner(ktx, deps, row, unknown.reason),
    )
    .exhaustive();
}

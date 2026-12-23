import { match } from 'ts-pattern';
import type { InstalledOperation, KernelWriteTx } from '../../kernel-parts.ts';
import { countScheduledTries } from '../count-scheduled-tries.ts';
import { pickAttemptStep } from '../decide/pick-attempt-step.ts';
import type { AttemptStep } from '../decide/pick-attempt-step.ts';
import type { AttemptResult, SendRow, SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import { readStanding } from './read-standing.ts';
import { writeNextTry } from './write-next-try.ts';
import { writeSendHeld } from './write-send-held.ts';
import { writeSendLost } from './write-send-lost.ts';
import { writeAttemptOutcome, writeSendOutcome } from './write-send-outcome.ts';
import { writeSendUnknown } from './write-send-unknown.ts';
import { writeSendWorking } from './write-send-working.ts';
import { writeUnresolved } from './write-unresolved.ts';

// The outcome transaction of one attempt. A send that has moved on since its claim, such as one the
// start sweep already marked unknown, keeps its state.
export interface AttemptEnded {
  readonly sendID: string;
  readonly attempt: number;

  // The operation as the attempt began, so its answer is recorded even if the operation has gone.
  readonly installed: InstalledOperation;
  readonly tries: number;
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

  const send = deps.context.operations.get(row.operation)?.operation.send;

  const step = pickAttemptStep(ended.result, {
    attempts: countScheduledTries(row),
    tries: ended.tries,
    hasProbe: ended.installed.operation.send?.probe !== undefined,
    mayHaveGone: row.may_have_gone === 1,
    nowMs: ktx.nowMs,
  });

  const writeFailed = (reason: string, mayHaveGone: boolean): Promise<void> =>
    writeAttemptOutcome(ktx, deps, row, {
      outcome: { kind: 'failed', reason, ...(mayHaveGone ? { mayHaveGone: true } : {}) },
      began: ended.installed,
    });

  const standing = await readStanding(ktx, deps, row);

  if (standing.isForgotten && step.kind !== 'done' && step.kind !== 'failed') {
    // A refusal is an answer, which the forget leaves without its words.
    await (ended.result.kind === 'refused'
      ? writeFailed(ended.result.reason, false)
      : writeAbandoned(ktx, deps, row, { by: 'forget', step }));

    return;
  }

  await match(step)
    .with({ kind: 'done' }, (done) =>
      writeAttemptOutcome(ktx, deps, row, {
        outcome: { kind: 'done', sent: done.sent, confirmedBy: null },
        began: ended.installed,
      }),
    )
    .with({ kind: 'failed' }, (failed) => writeFailed(failed.reason, failed.mayHaveGone))
    .with({ kind: 'retry' }, (retry) =>
      writeNextTry(ktx, deps, row, { atMs: retry.atMs, isRefusal: true }),
    )
    .with({ kind: 'ask' }, (ask) =>
      standing.isStopped
        ? writeAbandoned(ktx, deps, row, { by: 'stop', step: ask })
        : writeSendHeld(ktx, deps, row, {
            kind: 'asked',
            attempt: ended.attempt,
            sentence: ask.sentence,
            fields: ask.fields,
            mayHaveChanged: ask.mayHaveChanged,
          }),
    )
    .with({ kind: 'working' }, (working) =>
      standing.isStoppedSinceRetry
        ? writeAbandoned(ktx, deps, row, { by: 'stop', step: working })
        : writeSendWorking(ktx, deps, row, working.lookAtMs),
    )
    .with({ kind: 'unknown' }, () =>
      send === undefined
        ? writeSendLost(ktx, deps, row)
        : writeSendUnknown(ktx, deps, row, { send, tries: ended.tries }),
    )
    .with({ kind: 'give-up' }, (refused) =>
      writeUnresolved(ktx, deps, row, { reason: refused.reason, words: refused.words }),
    )
    .exhaustive();
}

interface Abandoned {
  readonly by: 'forget' | 'stop';
  readonly step: AttemptStep<unknown>;
}

// Gives up a send whose attempt ended with no answer. Only one that asked first, and said that
// nothing had changed, sent nothing.
function writeAbandoned(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  abandoned: Abandoned,
): Promise<void> {
  const sentNothing = abandoned.step.kind === 'ask' && !abandoned.step.mayHaveChanged;

  return writeSendOutcome(ktx, deps, row, {
    kind: 'abandoned',
    by: abandoned.by,
    ...(sentNothing ? {} : { mayHaveGone: true }),
  });
}

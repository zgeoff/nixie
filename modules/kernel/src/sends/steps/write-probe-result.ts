import { match } from 'ts-pattern';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ProbeResult } from '../../types.ts';
import { defaultTries } from '../constants.ts';
import { countScheduledTries } from '../count-scheduled-tries.ts';
import { pickProbeStep } from '../decide/pick-probe-step.ts';
import { pickRetryRule } from '../decide/pick-retry-rule.ts';
import { parseRetryRule } from '../parse-retry-rule.ts';
import { pickFoundDigest } from '../pick-found-digest.ts';
import { resolveStartBefore } from '../resolve-start-before.ts';
import { resolveTries } from '../resolve-tries.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readSendIntent } from './read-send-intent.ts';
import { readSendRow } from './read-send-row.ts';
import { readStanding } from './read-standing.ts';
import { writeNeverWent } from './write-never-went.ts';
import { writeNextTry } from './write-next-try.ts';
import { writeSendOutcome } from './write-send-outcome.ts';
import { writeSendWorking } from './write-send-working.ts';
import { writeUnprobed } from './write-unprobed.ts';
import { writeUnresolved } from './write-unresolved.ts';

export interface Probed {
  readonly sendID: string;

  // The attempt the probe asked about.
  readonly attempt: number;

  // What it found, or null for a send that has no probe, which needs only its next step.
  readonly found: ProbeResult<unknown> | null;

  // It found the send and nixie could not record that, so no answer lets it go again.
  readonly hasLanded?: true;
}

// Settles a send that may have gone, by what its probe found. A send that has moved on since, such as
// one a forget ended, keeps its state.
export async function writeProbeResult(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  probed: Probed,
): Promise<void> {
  const before = await readSendRow(ktx, probed.sendID);

  if (
    (before?.state !== 'unknown' && before?.state !== 'working') ||
    before.next_attempt_at_ms === null ||
    before.attempts !== probed.attempt
  ) {
    return;
  }

  const send = deps.context.operations.get(before.operation)?.operation.send;

  if (send === undefined) {
    await writeUnresolved(ktx, deps, before, { reason: 'operation-gone' });

    return;
  }

  const intent = await readSendIntent(ktx.tx, deps.context.log, before, send);

  if (intent.kind !== 'present') {
    await writeUnresolved(ktx, deps, before, { reason: 'intent-missing' });

    return;
  }

  if (probed.found === null) {
    await writeUnprobed(ktx, deps, before, { send, tries: resolveTries(send, intent.value) });

    return;
  }

  const found = await readUnclaimed(ktx, deps, before, probed.found);

  const canGoAgain = found.kind === 'missing' || found.kind === 'unknown';
  const tries = canGoAgain ? resolveTries(send, intent.value) : defaultTries;

  await ktx.append({
    kind: 'kernel.send-probed',
    subject: { type: 'kernel.send', id: probed.sendID },
    clear: { found: found.kind },
  });

  // What the probe found changes whether the send may have gone.
  const current = await readSendRow(ktx, probed.sendID);

  const row = current ?? before;

  const step = pickProbeStep(found, {
    retry: pickRetryRule(parseRetryRule(row), send.retry),
    isAnswered: row.asked_midway_at_ms !== null && probed.hasLanded !== true,
    isRestored: row.is_restored === 1,
    streak: row.unknown_streak,
    attempts: countScheduledTries(row),
    tries,
    keyFirstAttemptAtMs: row.key_first_attempt_at_ms ?? ktx.nowMs,
    nowMs: ktx.nowMs,
    isWorking: before.state === 'working',
    failedLooks: before.failed_looks,
  });

  await match(step)
    .with({ kind: 'done' }, (done) =>
      writeSendOutcome(ktx, deps, row, { kind: 'done', sent: done.sent, confirmedBy: 'probe' }),
    )
    .with({ kind: 'retry' }, (retry) =>
      writeNextTry(ktx, deps, row, { atMs: retry.atMs, isRefusal: false }),
    )
    .with({ kind: 'never-went' }, () =>
      writeNeverWent(ktx, deps, row, () => resolveStartBefore(send, intent.value, row)),
    )
    .with({ kind: 'look-again' }, async (look) => {
      const standing = await readStanding(ktx, deps, row);

      await (standing.isStoppedSinceRetry
        ? writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'stop' })
        : writeSendWorking(ktx, deps, row, look.atMs));
    })
    .with({ kind: 'give-up' }, (unresolved) => writeUnresolved(ktx, deps, row, unresolved))
    .exhaustive();
}

// What the service has under one ID settles one send only, so one that another send holds tells
// nothing about this one.
async function readUnclaimed(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  found: ProbeResult<unknown>,
): Promise<ProbeResult<unknown>> {
  if (found.kind !== 'landed') {
    return found;
  }

  const digest = pickFoundDigest(
    deps.context,
    deps.context.operations.get(row.operation),
    found.sent,
  );

  if (digest === null) {
    return found;
  }

  const holder = await ktx.db
    .selectFrom('kernel_sends')
    .select('send_id')
    .where('found_digest', '=', digest)
    .where('send_id', '!=', row.send_id)
    .executeTakeFirst();

  return holder === undefined ? found : { kind: 'unknown' };
}

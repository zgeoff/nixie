import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { WaitMarks } from '../../act/types.ts';
import type { JsonObject } from '../../core-tier/types.ts';
import { readHoldFacts } from '../../holds/read-holds.ts';
import { readSendHolds } from '../../holds/read-send-holds.ts';
import type { InstalledOperation, KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, ActionOrigin, AnyOperation, SendID, SendTimes } from '../../types.ts';
import { buildSendKey } from '../build-send-key.ts';
import { onlySendPlace } from '../constants.ts';
import { isKeyWindowClosed } from '../decide/is-key-window-closed.ts';
import { isRepeatBarred } from '../decide/is-repeat-barred.ts';
import { pickAttemptCheckStep } from '../decide/pick-attempt-check-step.ts';
import { pickMissingIntentStep } from '../decide/pick-missing-intent-step.ts';
import { pickRetryRule } from '../decide/pick-retry-rule.ts';
import { hasOnlyRefusals } from '../has-only-refusals.ts';
import { parseRetryRule } from '../parse-retry-rule.ts';
import type { SendsDeps } from '../types.ts';
import { readSendIntent } from './read-send-intent.ts';
import { readSendRow } from './read-send-row.ts';
import { writeSendHeld } from './write-send-held.ts';
import { writeSendOutcome } from './write-send-outcome.ts';
import { writeUnknownForOwner } from './write-send-unknown.ts';

export interface ClaimedAttempt {
  readonly actionID: ActionID;
  readonly sendID: SendID;
  readonly feature: string;

  // The operation as the attempt began, which records the answer even if it has gone since.
  readonly installed: InstalledOperation;
  readonly send: NonNullable<AnyOperation['send']>;
  readonly intent: unknown;
  readonly origin: ActionOrigin;
  readonly key: string;
  readonly attempt: number;
  readonly times: SendTimes;
  readonly given: JsonObject | null;
}

// Marks the attempt started once the policy allows it. Returns unchecked for a queued send that is
// held or not yet due, before it asks the policy, and null for one that ended or waits on the owner.
// Throws, which leaves the send queued as it was, when a stop or a fault kept the policy from ruling.
export async function writeClaim(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  marks: WaitMarks,
  sendID: string,
): Promise<ClaimedAttempt | 'unchecked' | null> {
  const row = await readSendRow(ktx, sendID);

  if (row?.state !== 'queued' || row.next_attempt_at_ms === null) {
    return null;
  }

  if (row.next_attempt_at_ms > ktx.nowMs) {
    return 'unchecked';
  }

  // Read where the attempt is marked as started, so a hold that commits first always wins.
  const facts = await readHoldFacts(ktx);
  const holds = await readSendHolds(ktx, facts, row);

  if (holds.length > 0) {
    return 'unchecked';
  }

  const installed = deps.context.operations.get(row.operation);
  const send = installed?.operation.send;

  // Nothing of a gone operation can run. One whose attempt may have happened is the user's to
  // settle, as for any lost answer.
  if (installed === undefined || send === undefined) {
    await (hasOnlyRefusals(row)
      ? writeSendOutcome(ktx, deps, row, {
          kind: 'failed',
          reason: `${row.operation} has gone, so nothing was sent`,
        })
      : writeUnknownForOwner(ktx, deps, row, 'no-retry'));

    return null;
  }

  const intent = await readSendIntent(ktx.tx, deps.context.log, row, send);

  if (intent.kind !== 'present') {
    const missing = pickMissingIntentStep(intent.kind, hasOnlyRefusals(row));

    await (missing.kind === 'end'
      ? writeSendOutcome(ktx, deps, row, missing.outcome)
      : writeUnknownForOwner(ktx, deps, row, 'intent-missing'));

    return null;
  }

  const retry = pickRetryRule(parseRetryRule(row), send.retry);

  const isBarred = isRepeatBarred({
    retry,
    isFoundMissing: row.found_missing === 1,
    unknownStreak: row.unknown_streak,
  });

  if (isBarred) {
    await writeUnknownForOwner(ktx, deps, row, 'no-retry');

    return null;
  }

  const isKeyClosed = isKeyWindowClosed({
    retry,
    hasOnlyRefusals: hasOnlyRefusals(row),
    firstAttemptAtMs: row.key_first_attempt_at_ms,
    lastAttemptAtMs: row.last_attempt_at_ms,
    ownerRetryAtMs: row.owner_retry_at_ms,
    nowMs: ktx.nowMs,
  });

  if (isKeyClosed) {
    await writeUnknownForOwner(ktx, deps, row, 'key-expired');

    return null;
  }

  const actionID = toTagged<ActionID>(row.action_id);
  const attempt = row.attempts + 1;

  const ruling = await deps.parts().actions.checkPolicy(ktx, {
    actionID,
    marks,
    check: {
      kind: 'attempt',
      sendID: toTagged<SendID>(sendID),
      attempt,
      answeredAtMs: row.answered_at_ms,
    },
  });

  if (ruling.kind === 'unusable-input') {
    await (hasOnlyRefusals(row)
      ? writeSendOutcome(ktx, deps, row, {
          kind: 'failed',
          reason: `${ruling.reason}, so nothing was sent`,
        })
      : writeUnknownForOwner(ktx, deps, row, 'intent-missing'));

    return null;
  }

  const step = pickAttemptCheckStep(ruling.kind, {
    askedAtMs: row.asked_at_ms,
    approvedAtMs: row.answered_at_ms,
  });

  if (step.kind === 'abandon') {
    await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'ruling' });

    return null;
  }

  if (step.kind === 'ask') {
    await writeSendHeld(ktx, deps, row, {
      kind: 'ruling',
      attempt,
      reason: ruling.reason,
      expiresAtMs: ruling.kind === 'ask' ? (ruling.expiresAtMs ?? null) : null,
    });

    return null;
  }

  const action = await deps.parts().actions.readAction(ktx, actionID);

  invariant(action !== null, 'a send belongs to a recorded action');

  const key = buildSendKey(row.action_id, onlySendPlace);

  await ktx.append({
    kind: 'kernel.send-attempt-started',
    subject: { type: 'kernel.send', id: sendID },
    clear: { attempt, key },
  });

  return {
    actionID,
    sendID: toTagged<SendID>(sendID),
    feature: installed.feature,
    installed,
    send,
    intent: intent.value,
    origin: { actor: action.actor, cause: action.cause },
    key,
    attempt,
    times: { queuedAtMs: row.queued_at_ms, startedAtMs: ktx.nowMs },
    given: await readGiven(ktx, deps, row.given_event_id),
  };
}

const GIVEN_PAYLOAD = z.object({ given: z.record(z.string(), z.json()) });

// What the user filled in when the attempt before asked, read back at each claim, after a restart
// too. A forget of the action erases it, and the next attempt then reads nothing.
async function readGiven(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  eventID: string | null,
): Promise<JsonObject | null> {
  if (eventID === null) {
    return null;
  }

  const read = await deps.context.log.readPayload(ktx.tx, eventID);

  if (read.kind !== 'present') {
    return null;
  }

  const parsed = GIVEN_PAYLOAD.safeParse(read.payload);

  return parsed.success ? parsed.data.given : null;
}

import { toTagged } from '@zgeoff/std';
import type { WaitMarks } from '../../act/types.ts';
import { readHoldFacts } from '../../holds/read-holds.ts';
import { readSendHolds } from '../../holds/read-send-holds.ts';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, AnyOperation, SendID } from '../../types.ts';
import { attemptChoices } from '../constants.ts';
import { isKeyWindowClosed } from '../decide/is-key-window-closed.ts';
import { pickAttemptCheckStep } from '../decide/pick-attempt-check-step.ts';
import { pickMissingIntentStep } from '../decide/pick-missing-intent-step.ts';
import { hasOnlyRefusals } from '../has-only-refusals.ts';
import type { SendsDeps } from '../types.ts';
import { readQuestionDescription } from './read-question-description.ts';
import { readSendIntent } from './read-send-intent.ts';
import { readSendRow } from './read-send-row.ts';
import { writeSendOutcome } from './write-send-outcome.ts';
import { writeUnknownForOwner } from './write-send-unknown.ts';

export interface ClaimedAttempt {
  readonly actionID: ActionID;
  readonly sendID: SendID;
  readonly feature: string;
  readonly send: NonNullable<AnyOperation['send']>;
  readonly intent: unknown;
  readonly key: string;
  readonly attempt: number;
}

// Rechecks the send under the writer, asks the policy, and marks the attempt started. Returns null
// when the send is no longer due, is held, has ended, or waits on the owner.
export async function writeClaim(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  marks: WaitMarks,
  sendID: string,
): Promise<ClaimedAttempt | null> {
  const row = await readSendRow(ktx, sendID);

  if (
    row?.state !== 'queued' ||
    row.next_attempt_at_ms === null ||
    row.next_attempt_at_ms > ktx.nowMs
  ) {
    return null;
  }

  // Read where the attempt is marked as started, so a hold that commits first always wins.
  const facts = await readHoldFacts(ktx);
  const holds = await readSendHolds(ktx, facts, row);

  if (holds.length > 0) {
    return null;
  }

  const installed = deps.context.operations.get(row.operation);
  const send = installed?.operation.send;

  if (installed === undefined || send === undefined) {
    await writeSendOutcome(ktx, deps, row, { kind: 'failed', reason: 'operation-missing' });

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

  const isKeyClosed = isKeyWindowClosed({
    retry: send.retry,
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

  const step = pickAttemptCheckStep(ruling.kind, {
    askedAtMs: row.asked_at_ms,
    approvedAtMs: row.answered_at_ms,
  });

  if (step.kind === 'abandon') {
    await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'ruling' });

    return null;
  }

  if (step.kind === 'ask') {
    const policyAtMs = ruling.kind === 'ask' ? (ruling.expiresAtMs ?? null) : null;

    await deps.parts().questions.raise(ktx, {
      actionID,
      reason: { kind: 'ruling', reason: ruling.reason, sendID: toTagged<SendID>(sendID) },
      choices: attemptChoices,
      description: await readQuestionDescription(ktx, deps, actionID),
      expiry: { operationAtMs: null, policyAtMs },
    });

    await ktx.append({
      kind: 'kernel.send-held',
      subject: { type: 'kernel.send', id: sendID },
      clear: { attempt },
    });

    return null;
  }

  await ktx.append({
    kind: 'kernel.send-attempt-started',
    subject: { type: 'kernel.send', id: sendID },
    clear: { attempt, key: sendID },
  });

  return {
    actionID,
    sendID: toTagged<SendID>(sendID),
    feature: installed.feature,
    send,
    intent: intent.value,
    key: sendID,
    attempt,
  };
}

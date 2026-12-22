import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, SendID } from '../../types.ts';
import { defaultSettlesWithinMs, unknownSendChoices } from '../constants.ts';
import { countScheduledTries } from '../count-scheduled-tries.ts';
import { pickRetryRule } from '../decide/pick-retry-rule.ts';
import type { UnknownStep } from '../decide/pick-unknown-step.ts';
import { pickUnknownStep } from '../decide/pick-unknown-step.ts';
import { parseRetryRule } from '../parse-retry-rule.ts';
import { parseSendUses } from '../parse-send-uses.ts';
import type { SendRow, SendsDeps, UnknownReason } from '../types.ts';
import { readQuestionDescription } from './read-question-description.ts';
import { writeSendResult } from './write-send-outcome.ts';

// While the kernel can still settle an unknown send, the action stays sending.
export async function writeSendUnknown(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<void> {
  const send = deps.context.operations.get(row.operation)?.operation.send;
  const streak = row.unknown_streak + 1;
  const lastAttemptAtMs = row.last_attempt_at_ms ?? ktx.nowMs;

  const step: UnknownStep =
    send === undefined
      ? { kind: 'ask', reason: 'no-retry' }
      : pickUnknownStep({
          retry: pickRetryRule(parseRetryRule(row), send.retry),
          hasProbe: send.probe !== undefined,
          streak,
          attempts: countScheduledTries(row),
          firstAttemptAtMs: row.key_first_attempt_at_ms ?? lastAttemptAtMs,
          lastAttemptAtMs,
          settlesWithinMs: send.settlesWithinMs ?? defaultSettlesWithinMs,
          nowMs: ktx.nowMs,
        });

  await ktx.append({
    kind: 'kernel.send-unknown',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: {
      attempts: row.attempts,
      streak,
      probeAtMs: step.kind === 'probe' ? step.atMs : null,
      reason: step.kind === 'ask' ? step.reason : null,
    },
  });

  if (step.kind === 'probe') {
    ktx.afterCommit(deps.wake);

    return;
  }

  await match(step)
    .with({ kind: 'retry' }, async (retry) => {
      await ktx.append({
        kind: 'kernel.send-retry-scheduled',
        subject: { type: 'kernel.send', id: row.send_id },
        clear: { nextAtMs: retry.atMs, isRefusal: false },
      });

      ktx.afterCommit(deps.wake);
    })
    .with({ kind: 'ask' }, () => writeOwnerQuestion(ktx, deps, row))
    .exhaustive();
}

// Marks a send the kernel can no longer move on its own as unknown, and asks the owner.
export async function writeUnknownForOwner(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  reason: UnknownReason,
): Promise<void> {
  await ktx.append({
    kind: 'kernel.send-unknown',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: { attempts: row.attempts, streak: row.unknown_streak, probeAtMs: null, reason },
  });

  await writeOwnerQuestion(ktx, deps, row);
}

// Asks the owner whether the send happened, and tells the acting thread the outcome is unknown.
export async function writeOwnerQuestion(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<void> {
  await writeUnknownQuestion(ktx, deps, row);
  await writeSendResult(ktx, deps, row, { kind: 'unknown', attempts: row.attempts });
}

// Asks the owner whether the send happened, with the words the action has now. A withdrawn question
// about an unknown send is asked again this way, since the send may have happened whatever changed.
export async function writeUnknownQuestion(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<void> {
  const actionID = toTagged<ActionID>(row.action_id);

  await deps.parts().questions.raise(ktx, {
    actionID,
    reason: { kind: 'unknown-send', sendID: toTagged<SendID>(row.send_id), attempts: row.attempts },
    choices: unknownSendChoices,
    description: await readQuestionDescription(ktx, deps, actionID),
    expiry: { operationAtMs: null, policyAtMs: null },
    uses: parseSendUses(row),
  });
}

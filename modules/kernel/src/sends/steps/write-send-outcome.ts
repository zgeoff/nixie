import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { pickResultTrace } from '../../act/pick-result-trace.ts';
import type { JsonObject, JsonValue } from '../../core-tier/types.ts';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, FinalOutcome, Outcome } from '../../types.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readSendIntent } from './read-send-intent.ts';

// Ends a send in ktx: the feature's record, the outcome event, the action's result and its late
// notice. The caller checks the send has not ended.
export async function writeSendOutcome(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  outcome: FinalOutcome<unknown>,
): Promise<void> {
  // A forget can erase the action while its attempt is out. The outcome still lands, so the fact of
  // the send stays, but it keeps none of the words the forget erased.
  const isForgotten = await deps.context.log.readIsErased(ktx.tx, {
    type: 'kernel.action',
    id: row.action_id,
  });

  const kept = isForgotten ? pickForgottenOutcome(outcome) : outcome;
  const installed = deps.context.operations.get(row.operation);
  const send = installed?.operation.send;

  if (installed !== undefined && send !== undefined) {
    const intent = await readSendIntent(ktx.tx, deps.context.log, row, send);

    if (intent.kind === 'present') {
      await send.record(
        deps.parts().actions.featureWriteTx(ktx, installed.feature),
        intent.value,
        kept,
      );
    }
  }

  // A failure's reason can quote the service or the input, so it stays sealed, and a later forget
  // that erases the action erases this event with it.
  await ktx.append({
    kind: 'kernel.send-outcome',
    subject: { type: 'kernel.send', id: row.send_id },
    references: [{ role: 'copies', target: { type: 'kernel.action', id: row.action_id } }],
    clear: {
      kind: kept.kind,
      by: kept.kind === 'abandoned' ? kept.by : null,
      confirmedBy: kept.kind === 'done' ? kept.confirmedBy : null,
    },
    payload: pickOutcomePayload(kept),
  });

  await writeSendResult(ktx, deps, row, kept);
}

// Settles the action as sent with this outcome, queues its late notice and wakes any waiter.
export async function writeSendResult(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  outcome: Outcome<unknown>,
): Promise<void> {
  const actions = deps.parts().actions;
  const actionID = toTagged<ActionID>(row.action_id);

  const action = await actions.readAction(ktx, actionID);
  const sending = await actions.readResult(ktx, actionID);

  await actions.settle(ktx, actionID, {
    kind: 'sent',
    actionID,
    value: action?.value ?? null,
    outcome,
    ...pickResultTrace(sending),
  });

  await deps.parts().notices.notifyLate(ktx, actionID);

  ktx.afterCommit(() => {
    deps.waiters.resolve(row.send_id, outcome);
  });
}

// The reason a failed send gives once a forget has erased its action.
const FORGOTTEN_REASON = 'The reason was erased with the action.';

function pickForgottenOutcome(outcome: FinalOutcome<unknown>): FinalOutcome<unknown> {
  return match<FinalOutcome<unknown>, FinalOutcome<unknown>>(outcome)
    .with({ kind: 'done' }, (done) => ({ ...done, sent: null }))
    .with({ kind: 'failed' }, () => ({ kind: 'failed', reason: FORGOTTEN_REASON }))
    .with({ kind: 'abandoned' }, (abandoned) => abandoned)
    .exhaustive();
}

function pickOutcomePayload(outcome: FinalOutcome<unknown>): JsonObject {
  return match(outcome)
    .with({ kind: 'done' }, (done) => ({ sent: toJSONOrNull(done.sent) }))
    .with({ kind: 'failed' }, (failed) => ({ reason: failed.reason }))
    .with({ kind: 'abandoned' }, () => ({}))
    .exhaustive();
}

function toJSONOrNull(value: unknown): JsonValue {
  const parsed = z.json().safeParse(value);

  return parsed.success ? parsed.data : null;
}

import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { checkApplied } from '../../act/apply-action.ts';
import { collectSources, collectTouched } from '../../act/collect-sources.ts';
import { pickRefusalSentence } from '../../act/pick-refusal-sentence.ts';
import { pickResultTrace } from '../../act/pick-result-trace.ts';
import { scrubOutcome } from '../../act/scrub-result.ts';
import type { JsonObject, JsonValue } from '../../core-tier/types.ts';
import type {
  ActionView,
  InstalledOperation,
  KernelWriteTx,
  TouchedSubjects,
} from '../../kernel-parts.ts';
import type { ActionID, ActionResult, Applied, FinalOutcome, Outcome } from '../../types.ts';
import { callerGraceMs } from '../constants.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readSendIntent } from './read-send-intent.ts';

// What record left behind: the subjects it read and wrote, and the answer it returned, if any.
interface SendEnd {
  readonly touched: TouchedSubjects;
  readonly answer: {
    readonly installed: InstalledOperation;
    readonly applied: Applied<unknown, unknown>;
  } | null;
}

const NOTHING_RECORDED: SendEnd = { answer: null, touched: { reads: [], writes: [] } };

// A send as it ends, with its operation as it was when the attempt began, when one is out.
export interface EndingSend extends SendRow {
  readonly installed?: InstalledOperation;
}

// Ends a send in ktx: the feature's record, the outcome event, the action's result and its late
// notice. The caller checks the send has not ended.
export async function writeSendOutcome(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: EndingSend,
  outcome: FinalOutcome<unknown>,
): Promise<void> {
  const installed = row.installed ?? deps.context.operations.get(row.operation);

  // A forget can erase the action while its attempt is out. The outcome still lands, so the fact of
  // the send stays, but it keeps none of the words the forget erased.
  const isForgotten = await deps.context.log.readIsErased(ktx.tx, {
    type: 'kernel.action',
    id: row.action_id,
  });

  const kept = isForgotten ? pickForgottenOutcome(outcome) : outcome;
  const send = installed?.operation.send;
  let ended = NOTHING_RECORDED;

  if (installed !== undefined && send !== undefined) {
    const intent = await readSendIntent(ktx.tx, deps.context.log, row, send);

    if (intent.kind === 'present') {
      const touched: TouchedSubjects = { reads: [], writes: [] };

      const recorded = await send.record(
        deps.parts().actions.featureWriteTx(ktx, installed.feature, touched),
        intent.value,
        kept,
        { queuedAtMs: row.queued_at_ms, startedAtMs: row.last_attempt_at_ms },
      );

      // The action's record was forgotten while the attempt was out, so nothing keeps the answer.
      const hasAnswer = recorded !== undefined && kept.kind === 'done' && !isForgotten;

      ended = {
        touched: isForgotten ? ended.touched : touched,
        answer: hasAnswer ? { installed, applied: checkApplied(installed, recorded) } : null,
      };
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
    payload: ended.answer === null ? pickOutcomePayload(scrubOutcome(kept, ktx.scrubText)) : {},
  });

  await writeEndedResult(ktx, deps, row, { outcome: kept, ...ended });
}

// Tells the action's caller how its send stands when no record ran, such as an unknown outcome.
export function writeSendResult(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  outcome: Outcome<unknown>,
): Promise<void> {
  return writeEndedResult(ktx, deps, row, { outcome, ...NOTHING_RECORDED });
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

function pickOutcomePayload(outcome: Outcome<unknown>): JsonObject {
  return match(outcome)
    .with({ kind: 'done' }, (done) => ({ sent: toJSONOrNull(done.sent) }))
    .with({ kind: 'failed' }, (failed) => ({ reason: failed.reason }))
    .with({ kind: 'abandoned' }, { kind: 'unknown' }, () => ({}))
    .exhaustive();
}

function toJSONOrNull(value: unknown): JsonValue {
  const parsed = z.json().safeParse(value);

  return parsed.success ? parsed.data : null;
}

interface EndedSend extends SendEnd {
  readonly outcome: Outcome<unknown>;
}

// Settles the action with the recorded answer, or as sent with the outcome, queues its late notice
// and wakes any waiter.
async function writeEndedResult(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  ended: EndedSend,
): Promise<void> {
  const actions = deps.parts().actions;
  const actionID = toTagged<ActionID>(row.action_id);

  const action = await actions.readAction(ktx, actionID);
  const current = await actions.readResult(ktx, actionID);

  const trace = pickResultTrace(current);

  const touched = {
    reads: [...(trace.sources ?? []), ...ended.touched.reads],
    writes: ended.touched.writes,
  };

  const sources = collectTouched(touched);

  const result =
    ended.answer === null
      ? ({
          kind: 'sent',
          actionID,
          outcome: ended.outcome,
          ...trace,
          ...(sources.length === 0 ? {} : { sources }),
        } as const)
      : buildAnsweredResult(actionID, ended.answer, action?.input, touched);

  await actions.settle(ktx, actionID, result, ended.touched.reads);

  // A caller that waits in this process takes the result itself, and the notice with it.
  const holdMs = deps.waiters.has(row.send_id) ? callerGraceMs : 0;

  await deps.parts().notices.notifyLate(ktx, actionID, holdMs);

  ktx.afterCommit(() => {
    deps.waiters.resolve(row.send_id, ended.outcome);
  });
}

function buildAnsweredResult(
  actionID: ActionID,
  answer: NonNullable<SendEnd['answer']>,
  input: ActionView['input'] | undefined,
  touched: TouchedSubjects,
): ActionResult {
  const operation = answer.installed.operation;

  return match<Applied<unknown, unknown>, ActionResult>(answer.applied)
    .with({ kind: 'done' }, (done) => {
      const isPrivate =
        input?.kind === 'present' && operation.isPrivate?.(input.value, done.value) === true;

      return {
        kind: 'done',
        actionID,
        value: done.value,
        sources: collectSources(answer.installed, done.value, touched),
        ...(isPrivate ? { isPrivate: true as const } : {}),
      };
    })
    .with({ kind: 'refused' }, (refused) => ({
      kind: 'refused',
      actionID,
      refusal: refused.refusal,
      ...pickRefusalSentence(answer.installed, refused.refusal),
    }))
    .exhaustive();
}

import { isStoreFailure } from '@heynixie/storage';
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
import { pickFoundDigest } from '../pick-found-digest.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readSendIntent } from './read-send-intent.ts';

// Ends a send in ktx: the feature's record, the outcome event, the action's result and its late
// notice. The caller checks the send has not ended.
export function writeSendOutcome(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  outcome: FinalOutcome<unknown>,
): Promise<void> {
  return writeOutcome(ktx, deps, row, { outcome, standsWithoutRecord: false, began: null });
}

export interface AttemptOutcome {
  readonly outcome: FinalOutcome<unknown>;

  // The operation as the attempt began, which records the answer even if it has gone since.
  readonly began: InstalledOperation;
}

// Ends a send the way writeSendOutcome does, with the answer of the attempt that was out.
export function writeAttemptOutcome(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  attempt: AttemptOutcome,
): Promise<void> {
  return writeOutcome(ktx, deps, row, { ...attempt, standsWithoutRecord: false });
}

// Ends a send the owner said happened. A record that fails keeps nothing, and the action settles as
// sent with the plain outcome.
export function writeOwnerConfirmedOutcome(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  confirmedBy: string,
): Promise<void> {
  return writeOutcome(ktx, deps, row, {
    outcome: { kind: 'done', sent: null, confirmedBy },
    standsWithoutRecord: true,
    began: null,
  });
}

// How a send ends. That a send happened, on the owner's word, stands even when record fails.
interface Ending {
  readonly outcome: FinalOutcome<unknown>;
  readonly standsWithoutRecord: boolean;
  readonly began: InstalledOperation | null;
}

async function writeOutcome(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  ending: Ending,
): Promise<void> {
  // A forget can erase the action while its attempt is out. The outcome still lands, so the fact of
  // the send stays, but it keeps none of the words the forget erased.
  const isForgotten = await deps.context.log.readIsErased(ktx.tx, {
    type: 'kernel.action',
    id: row.action_id,
  });

  const outcome = pickMarkedOutcome(ending.outcome, row);
  const kept = isForgotten ? pickForgottenOutcome(outcome) : outcome;
  const recording = { kept, isForgotten, began: ending.began };

  // A send given up on has no answer to keep, so a record that fails stops neither a forget nor the
  // user's answer about a forgotten action.
  const isDropped = outcome.kind === 'abandoned' && (isForgotten || outcome.by === 'forget');
  const standsWithoutRecord = ending.standsWithoutRecord || isDropped;
  const recordedAfterSeq = isForgotten ? await deps.context.log.readHeadSeq(ktx.tx) : null;

  const ended = standsWithoutRecord
    ? await runRecordOrNothing(ktx, deps, row, recording)
    : await runRecord(ktx, deps, row, recording);

  // Before the outcome, which holds no forgotten word and stays.
  if (isForgotten || isDropped) {
    await eraseEndedSend(ktx, deps, row, recordedAfterSeq);
  }

  const foundDigest =
    outcome.kind === 'done'
      ? pickFoundDigest(
          deps.context,
          ending.began ?? deps.context.operations.get(row.operation),
          outcome.sent,
        )
      : null;

  // The log and any waiter get the outcome with known secrets cut; record saw it whole.
  const scrubbed = scrubOutcome(kept, ktx.scrubText);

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
      ...(kept.kind !== 'done' && kept.mayHaveGone === true ? { mayHaveGone: true } : {}),
      ...(kept.kind === 'failed' && kept.tooLate === true ? { tooLate: true } : {}),
      ...(foundDigest === null ? {} : { foundDigest }),
    },
    payload: ended.answer === null ? pickOutcomePayload(scrubbed) : {},
  });

  await writeEndedResult(ktx, deps, row, { outcome: scrubbed, ...ended });
}

// Unless it is found done, a send with an attempt that was neither refused nor proven missing says
// that it may have gone.
function pickMarkedOutcome(outcome: FinalOutcome<unknown>, row: SendRow): FinalOutcome<unknown> {
  return outcome.kind !== 'done' && row.may_have_gone === 1
    ? { ...outcome, mayHaveGone: true }
    : outcome;
}

// The reason a failed send gives once a forget has erased its action.
const FORGOTTEN_REASON = 'The reason was erased with the action.';

function pickForgottenOutcome(outcome: FinalOutcome<unknown>): FinalOutcome<unknown> {
  return match<FinalOutcome<unknown>, FinalOutcome<unknown>>(outcome)
    .with({ kind: 'done' }, (done) => ({ ...done, sent: null }))
    .with({ kind: 'failed' }, (failed) => ({ ...failed, reason: FORGOTTEN_REASON }))
    .with({ kind: 'abandoned' }, (abandoned) => abandoned)
    .exhaustive();
}

// The outcome record runs on, and whether a forget erased the action while the attempt was out.
interface Recording {
  readonly kept: FinalOutcome<unknown>;
  readonly isForgotten: boolean;
  readonly began: InstalledOperation | null;
}

// What record left behind: the subjects it read and wrote, and the answer it returned, if any.
interface SendEnd {
  readonly touched: TouchedSubjects;
  readonly answer: {
    readonly installed: InstalledOperation;
    readonly applied: Applied<unknown, unknown>;
  } | null;
}

const NOTHING_RECORDED: SendEnd = { answer: null, touched: { reads: [], writes: [] } };

// Runs record in a savepoint, so a record that fails leaves none of its writes. A failure of the
// store still throws.
async function runRecordOrNothing(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  recording: Recording,
): Promise<SendEnd> {
  try {
    return await ktx.tx.withSavepoint((inner) =>
      runRecord({ ...ktx, tx: inner }, deps, row, recording),
    );
  } catch (error) {
    if (isStoreFailure(error)) {
      throw error;
    }

    return NOTHING_RECORDED;
  }
}

// Runs the feature's record on the outcome, and keeps what it read, wrote and returned.
async function runRecord(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  recording: Recording,
): Promise<SendEnd> {
  const installed = recording.began ?? deps.context.operations.get(row.operation);
  const send = installed?.operation.send;

  if (installed === undefined || send === undefined) {
    return NOTHING_RECORDED;
  }

  const intent = await readSendIntent(ktx.tx, deps.context.log, row, send);

  if (intent.kind !== 'present') {
    return NOTHING_RECORDED;
  }

  const touched: TouchedSubjects = { reads: [], writes: [] };

  const recorded = await send.record(
    deps.parts().actions.featureWriteTx(ktx, installed.feature, touched),
    intent.value,
    recording.kept,
  );

  // The action's record was forgotten while the attempt was out, so nothing keeps the answer.
  const hasAnswer =
    recorded !== undefined && recording.kept.kind === 'done' && !recording.isForgotten;

  return {
    touched: recording.isForgotten ? NOTHING_RECORDED.touched : touched,
    answer: hasAnswer ? { installed, applied: checkApplied(installed, recorded) } : null,
  };
}

// No attempt needs what the send was to say any more, so it goes with what was forgotten. When the
// action was forgotten, record still got the send's words, so all that it wrote goes too, linked to
// the action or not. recordedAfterSeq is where that begins, or null for an action that stays.
async function eraseEndedSend(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  recordedAfterSeq: number | null,
): Promise<void> {
  const send = { type: 'kernel.send', id: row.send_id };
  const action = { type: 'kernel.action', id: row.action_id };
  const forgotten = recordedAfterSeq === null ? [send] : [send, action];

  const traced = await deps.context.log.traceCopies(ktx.tx, forgotten);

  const recordedIDs =
    recordedAfterSeq === null ? [] : await readIDsAfter(ktx, deps, recordedAfterSeq);

  await deps.context.log.erase(
    ktx.tx,
    { subject: send, eventIDs: [...traced.events.map((event) => event.eventID), ...recordedIDs] },
    { actorID: 'kernel', atMs: ktx.nowMs },
  );

  ktx.afterCommit(() => {
    void deps.context.store.scrub();
  });
}

async function readIDsAfter(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  afterSeq: number,
): Promise<readonly string[]> {
  const eventIDs: string[] = [];

  let page = await deps.context.log.read(ktx.tx, { afterSeq });

  while (page.length > 0) {
    eventIDs.push(...page.map((event) => event.eventID));

    page = await deps.context.log.read(ktx.tx, { afterSeq: page.at(-1)?.seq ?? afterSeq });
  }

  return eventIDs;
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

  // Only an answer needs the input, so a send that a forget ends never opens a damaged record.
  const action = ended.answer === null ? null : await actions.readAction(ktx, actionID);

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

    // A stop or a forget ends a send that waits for the rules outside the worker.
    deps.context.failures.clearSend(actionID);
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

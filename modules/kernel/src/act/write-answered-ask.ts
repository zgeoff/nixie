import { toErrorFields } from '@heynixie/logger';
import { isStoreFailure } from '@heynixie/storage';
import { toTagged } from '@zgeoff/std';
import type { Answerer, KernelWriteTx } from '../kernel-parts.ts';
import { buildQuestionReason } from '../questions/decisions/build-question-reason.ts';
import { readRaisedText } from '../questions/read-raised-text.ts';
import type { QuestionRow } from '../questions/types.ts';
import type { ActionID, AnsweredAsk, PolicyFacts, QuestionID, RulingReason } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { buildPolicyFacts } from './build-policy-facts.ts';
import { describeError } from './describe-error.ts';
import { markWaitStage } from './mark-wait-stage.ts';
import { parseActInput } from './parse-act-input.ts';
import { PrivateReasonError } from './private-reason-error.ts';
import { readIsFailurePrivate } from './read-action-privacy.ts';
import { readActionView } from './read-action-view.ts';
import { readImpact } from './read-impact.ts';
import type { ActDeps, WaitMarks } from './types.ts';

export interface AnsweredQuestion {
  readonly row: QuestionRow;
  readonly answerer: Answerer;

  // When a held answer was given; null for an answer given now.
  readonly heldAtMs: number | null;
  readonly given:
    | {
        readonly choice: 'approve';

        // What the rules judged, or null for an action the user edited.
        readonly asked: PolicyFacts | null;
      }

    // Nothing judged a rejection, so what the rules asked about is worked out here.
    | { readonly choice: 'reject' };
}

// The name a health list gives the work of telling the distribution of an answer.
const ANSWERED_HOOK = 'kernel.on-answered';

const HOOK_WAITED =
  'it waited on something outside the database, such as a timer or a fetch, so it was skipped';

// Tells the distribution of an answer in the commit that takes it. The answer stands whatever the
// hook does: a throw rolls back the hook's own writes, a hook that waited is skipped as the write
// runs again, and either shows in nixie's health, because nothing tells it of that answer again.
export async function writeAnsweredAsk(
  deps: ActDeps,
  ktx: KernelWriteTx,
  marks: WaitMarks,
  answered: AnsweredQuestion,
): Promise<void> {
  const hook = deps.context.onAnswered;
  const failures = deps.context.failures;

  if (hook === null) {
    return;
  }

  const recordFault = (error: unknown): void => {
    ktx.afterCommit(() => {
      void failures.recordFailure({
        worker: ANSWERED_HOOK,
        reason: describeError(error),
        error: toErrorFields(error),
        notRetried: true,
      });
    });
  };

  if (marks.waited.has('answered')) {
    recordFault(new Error(HOOK_WAITED));

    return;
  }

  markWaitStage(marks, 'answered');

  try {
    const ask = await readAnsweredAsk(deps, ktx, answered);

    await ktx.tx.withSavepoint((inner) => hook(ktx.wire(inner), ask));

    ktx.afterCommit(() => {
      failures.clearWorker(ANSWERED_HOOK);
    });
  } catch (error) {
    if (isStoreFailure(error)) {
      throw error;
    }

    recordFault(error);
  } finally {
    markWaitStage(marks, null);
  }
}

async function readAnsweredAsk(
  deps: ActDeps,
  ktx: KernelWriteTx,
  answered: AnsweredQuestion,
): Promise<AnsweredAsk> {
  const row = answered.row;
  const actionID = toTagged<ActionID>(row.action_id);
  const given = answered.given;

  const reason = await readReason(deps, ktx, row);

  return {
    questionID: toTagged<QuestionID>(row.question_id),
    actionID,
    choice: given.choice,
    answeredBy: answered.answerer.actor,
    atMs: answered.heldAtMs ?? ktx.nowMs,
    reason,
    asked: given.choice === 'approve' ? given.asked : await readPolicyFacts(deps, ktx, actionID),
  };
}

async function readReason(
  deps: ActDeps,
  ktx: KernelWriteTx,
  row: QuestionRow,
): Promise<RulingReason> {
  const raised = await readRaisedText(ktx, deps.context, row);

  const reason = buildQuestionReason(row, raised);

  if (reason.kind !== 'ruling') {
    throw new Error('only an answer to a card that the rules raised is told');
  }

  return reason.reason;
}

// What the rules would judge of the action now, from the input it was asked with.
async function readPolicyFacts(
  deps: ActDeps,
  ktx: KernelWriteTx,
  actionID: ActionID,
): Promise<PolicyFacts> {
  const view = await readActionView(deps, ktx, actionID);

  const installed = view === null ? undefined : deps.context.operations.get(view.operation);

  if (view === null || installed === undefined || view.input.kind !== 'present') {
    throw new Error('the rejected action or its input is gone');
  }

  const parsed = parseActInput(installed.operation, view.input.value);

  if (parsed.kind === 'invalid') {
    throw new Error(`the stored input of ${installed.name} no longer parses`);
  }

  const read = await readImpact(deps, ktx, { installed, asker: view, value: parsed.value });

  if (read.kind === 'failed') {
    const isPrivate = await readIsFailurePrivate(deps, ktx, actionID);

    throw isPrivate
      ? new PrivateReasonError({ text: read.reason, sources: [] })
      : new Error(read.reason);
  }

  return buildPolicyFacts({
    installed,
    asker: view,
    value: parsed.value,
    inputDigest: buildInputDigest(installed.name, parsed.plain, deps.env.fingerprint),
    impact: read.impact,
    answers: read.answers,
    atMs: ktx.nowMs,
  });
}

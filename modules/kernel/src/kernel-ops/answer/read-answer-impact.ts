import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildActionOrigin } from '../../act/build-action-origin.ts';
import { describeError } from '../../act/describe-error.ts';
import { parseActInput } from '../../act/parse-act-input.ts';
import { pickEffects } from '../../act/pick-effects.ts';
import { PrivateReasonError } from '../../act/private-reason-error.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import type { BorrowedImpact, KernelOpsKit, KernelReadTx } from '../../kernel-parts.ts';
import { buildEditedInput } from '../../questions/decisions/build-edited-input.ts';
import type { ActionID, Edit } from '../../types.ts';
import { ANSWER_ONLY_IMPACT, pickAnswerImpact } from '../decisions/pick-answer-impact.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';

// The policy judges an answer that runs an action by that action's impact, with the answer's edits
// applied, so approving a change that widens access reads as widening access.
export async function readAnswerImpact(
  kit: KernelOpsKit,
  ktx: KernelReadTx,
  value: unknown,
  reads: SubjectRef[],
): Promise<BorrowedImpact> {
  const answer = KERNEL_OP_SCHEMAS.answer.parse(value);

  const row = await ktx.db
    .selectFrom('kernel_questions')
    .select(['state', 'action_id', 'send_id'])
    .where('question_id', '=', answer.questionID)
    .executeTakeFirst();

  const question = row === undefined ? null : { state: row.state, actionID: row.action_id };
  const plan = pickAnswerImpact(question, answer.choice);

  if (plan.kind === 'answer-only') {
    return { impact: plan.impact, answers: null };
  }

  // What the user fills in for an attempt changes nothing of the action they approved.
  const edits = row?.send_id === null ? (answer.edits ?? []) : [];
  const actionID = toTagged<ActionID>(plan.actionID);

  return readTargetImpact(kit, ktx, { actionID, edits, reads });
}

const ANSWER_ONLY: BorrowedImpact = { impact: ANSWER_ONLY_IMPACT, answers: null };

interface Target {
  readonly actionID: ActionID;
  readonly edits: readonly Edit[];
  readonly reads: SubjectRef[];
}

// An input that is gone, or edits the answer will refuse, run nothing, so they carry the answer's
// own impact.
async function readTargetImpact(
  kit: KernelOpsKit,
  ktx: KernelReadTx,
  target: Target,
): Promise<BorrowedImpact> {
  const actionID = target.actionID;
  const edits = target.edits;
  const actions = kit.parts().actions;

  const view = await actions.readAction(ktx, actionID);

  invariant(
    view !== null,
    `a question names the action ${actionID}, which the kernel does not hold`,
  );

  const installed = kit.context.operations.get(view.operation);

  const stored = await actions.readInput(ktx, actionID);

  if (installed === undefined || stored.kind !== 'present') {
    return ANSWER_ONLY;
  }

  const input =
    edits.length === 0
      ? stored.input
      : await readEditedInput(kit, ktx, { ...target, stored: stored.input });

  if (input === null) {
    return ANSWER_ONLY;
  }

  const parsed = parseActInput(installed.operation, input);

  if (parsed.kind === 'invalid') {
    return ANSWER_ONLY;
  }

  // An edit that the check turns down runs nothing, and impact may rely on what the check held.
  if (edits.length > 0 && (await actions.checkEdited(ktx, actionID, input)) !== null) {
    return ANSWER_ONLY;
  }

  try {
    const impact = await installed.operation.impact(parsed.value, {
      ...kit.featureRead(ktx, installed.feature, target.reads),
      action: buildActionOrigin(kit.context.operations, view),
    });

    // The places can come from the action's input, so a forget of the action reaches a copy of them.
    target.reads.push({ type: 'kernel.action', id: actionID });

    return {
      impact,
      answers: { operation: installed.name, effects: pickEffects(installed, impact) },
    };
  } catch (error) {
    // The answer fails with this error, and its reply and its record are open to anyone.
    const isPrivate = await actions.readIsFailurePrivate(ktx, actionID, [input]);

    if (isPrivate) {
      throw new PrivateReasonError({
        text: describeError(error),
        sources: [{ type: 'kernel.action', id: actionID }],
      });
    }

    throw error;
  }
}

interface EditRequest extends Target {
  readonly stored: unknown;
}

async function readEditedInput(
  kit: KernelOpsKit,
  ktx: KernelReadTx,
  request: EditRequest,
): Promise<unknown> {
  const json = z.json().safeParse(request.stored);

  const drawn = await kit.parts().actions.redraw(ktx, request.actionID, request.stored);

  const description = drawn.description;

  request.reads.push(...drawn.reads);

  if (!json.success || description.kind !== 'drawn') {
    return null;
  }

  const edited = buildEditedInput(json.data, description.value, request.edits);

  return edited.kind === 'edited' ? edited.input : null;
}

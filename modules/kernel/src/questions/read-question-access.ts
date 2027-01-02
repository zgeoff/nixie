import { toTagged } from '@zgeoff/std';
import { readActionFacts } from '../act/read-action-facts.ts';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import { canReadWork } from '../actors/can-read-work.ts';
import type { KernelContext, KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, QuestionID, Viewer } from '../types.ts';
import { readQuestionRow } from './claim-question.ts';

export async function readQuestionAccess(
  ktx: KernelReadTx,
  context: KernelContext,
  viewer: Viewer,
  questionID: QuestionID,
) {
  if (
    context.actors.isRetired(viewer.actor.id) ||
    (viewer.work !== undefined &&
      !context.operationsFor(viewer.work.caller).includes('kernel.answer') &&
      !context.operationsFor(viewer.work.caller).includes('kernel.questions')) ||
    (await readStoppedCause(ktx, viewer.cause)) !== null
  ) {
    return 'hidden';
  }

  const row = await readQuestionRow(ktx, questionID);

  if (row === undefined) {
    return 'hidden';
  }

  const action = await readActionFacts(ktx, toTagged<ActionID>(row.action_id));

  if (
    action === null ||
    (viewer.work !== undefined && !canReadWork(action.actorID, action.work, viewer))
  ) {
    return 'hidden';
  }

  const access = context.authority.questionAccess(viewer.actor.id, action);

  return access === 'answer' &&
    viewer.work !== undefined &&
    !context.operationsFor(viewer.work.caller).includes('kernel.answer')
    ? 'read'
    : access;
}

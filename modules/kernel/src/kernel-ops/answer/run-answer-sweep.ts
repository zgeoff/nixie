import { toTagged } from '@zgeoff/std';
import type { KernelOpsKit } from '../../kernel-parts.ts';
import type { ActionID } from '../../types.ts';

const STRANDED_ANSWER_REASON =
  'The host stopped before this answer was recorded. The question shows what happened.';

export const BEGUN_APPROVAL_REASON =
  'nixie stopped after it began this approved action, so part of it may have run. nixie will not run it again on its own; check what it did.';

export const BEGUN_CALL_REASON =
  'nixie stopped after this began, so part of it may have happened. Check what it did before you make the call again.';

// Settles as failed, before any new action runs, each answer a stop left preparing and each held
// action whose approval claimed its question but never settled, since its prepare began; returns
// how many it settled.
export function runAnswerSweep(kit: KernelOpsKit): Promise<number> {
  return kit.context.write(async (ktx) => {
    const answers = await ktx.db
      .selectFrom('kernel_actions')
      .select(['action_id'])
      .where('operation', '=', 'kernel.answer')
      .where('state', '=', 'preparing')
      .execute();

    for (const row of answers) {
      const actionID = toTagged<ActionID>(row.action_id);

      await kit.parts().actions.settle(ktx, actionID, {
        kind: 'failed',
        actionID,
        reason: STRANDED_ANSWER_REASON,
      });
    }

    // A call that acts once records its start before its prepare; one still preparing was cut off.
    const calls = await ktx.db
      .selectFrom('kernel_actions')
      .select(['action_id'])
      .where('operation', '!=', 'kernel.answer')
      .where('state', '=', 'preparing')
      .execute();

    for (const row of calls) {
      const actionID = toTagged<ActionID>(row.action_id);

      await kit.parts().actions.settle(ktx, actionID, {
        kind: 'failed',
        actionID,
        reason: BEGUN_CALL_REASON,
      });
    }

    const approvals = await ktx.db
      .selectFrom('kernel_questions')
      .innerJoin('kernel_actions', 'kernel_actions.action_id', 'kernel_questions.action_id')
      .select(['kernel_questions.action_id'])
      .where('kernel_questions.state', '=', 'answered')
      .where('kernel_questions.choice', '=', 'approve')
      .where('kernel_questions.send_id', 'is', null)
      .where('kernel_actions.state', '=', 'asked')
      .execute();

    for (const row of approvals) {
      const actionID = toTagged<ActionID>(row.action_id);

      await kit.parts().actions.settle(ktx, actionID, {
        kind: 'failed',
        actionID,
        reason: BEGUN_APPROVAL_REASON,
      });

      await kit.parts().notices.notifyLate(ktx, actionID);
    }

    return answers.length + calls.length + approvals.length;
  });
}

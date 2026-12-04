import type { AnswerGate } from '../passkey/create-passkey-answer-gate';
import type { ApprovalRun } from './run-approval-answer';

// A tap that an answer opened stays only when the answer approved the row, because only an approval
// queues the action that uses it. A refusal, a decline or a throw drops it.
export function dropUnapprovedTap(gate: AnswerGate, run: ApprovalRun | null): void {
  const opened = gate.readOpened();

  if (opened === null) {
    return;
  }

  const isApproved =
    run?.status === 'settled' &&
    run.settlement.status === 'answered' &&
    run.settlement.result.state === 'approved';

  if (!isApproved) {
    opened.check.drop(opened.actionID);
  }
}

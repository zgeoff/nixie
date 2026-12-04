import type { LegacyCaller } from './answer-legacy-proposal';
import { answerLegacyProposal } from './answer-legacy-proposal';
import type { ProposalAPIContext } from './build-proposal-core-deps';
import type { ActionProposalAnswer, ActionProposalResult } from './types';

// An answer lands in the inbox of the task that asked, so the task hears it. An approval runs
// nothing yet.
export async function runActionProposalAnswer(
  context: ProposalAPIContext,
  request: ActionProposalAnswer,
  caller?: LegacyCaller,
): Promise<ActionProposalResult> {
  const settlement = await answerLegacyProposal(
    context,
    {
      runInForceSeed: () => Promise.resolve(),
      ...(caller === undefined ? {} : { caller }),
    },
    'action',
    {
      proposalID: request.proposalID,
      choice: request.answer === 'approve' ? 'approve' : 'decline',
      ...(request.answer === 'reject' && request.reason !== null ? { note: request.reason } : {}),
    },
  );

  if (settlement.status === 'answered') {
    return {
      status: request.answer === 'approve' ? 'approved' : 'declined',
      proposalID: request.proposalID,
    };
  }

  if (settlement.refusal.error === 'NOT_FOUND') {
    return { status: 'refused', code: 'NOT_FOUND', reason: 'nothing has that ID' };
  }

  if (settlement.refusal.error === 'NOT_ALLOWED') {
    return {
      status: 'refused',
      code: 'CONFLICT',
      reason: 'the call needs a fresh passkey tap, which only a device gives',
    };
  }

  // An entry that changed since the card opened makes the answer stale, which is not a closed card
  if (settlement.refusal.error === 'CONFLICT') {
    return {
      status: 'refused',
      code: 'CONFLICT',
      reason: 'the proposal changed since its card showed it',
    };
  }

  return {
    status: 'refused',
    code: 'PROPOSAL_CLOSED',
    reason: 'the proposal is answered or lapsed',
  };
}

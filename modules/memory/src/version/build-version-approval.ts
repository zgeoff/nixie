import type { MemoryApproval } from '@heynixie/sessions/memory';
import type { ReviewReason } from '../gate/gate-context';
import type { ProposalOperationKind } from '../types';

export interface ApprovedProposal {
  readonly operation: ProposalOperationKind;
  readonly reason: ReviewReason;
}

export function buildVersionApproval(proposal: ApprovedProposal | null): MemoryApproval | null {
  if (proposal === null) {
    return null;
  }

  return {
    isQuotePasted: proposal.operation === 'remember' && proposal.reason === 'quote_in_quoted_block',
  };
}

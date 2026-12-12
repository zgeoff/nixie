import type { MemoryApproval } from '@heynixie/sessions/memory';
import type { ProposalOperationKind } from '../types';

// The proposal that an older release held a version's write for, which the user approved. Nothing
// holds a write as a proposal now, and a version from then reads as it did.
export interface ApprovedProposal {
  readonly operation: ProposalOperationKind;
  readonly reason: string;
}

export function buildVersionApproval(proposal: ApprovedProposal | null): MemoryApproval | null {
  if (proposal === null) {
    return null;
  }

  return {
    isQuotePasted: proposal.operation === 'remember' && proposal.reason === 'quote_in_quoted_block',
  };
}

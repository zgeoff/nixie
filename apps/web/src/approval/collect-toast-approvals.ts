import type { ApprovalRead } from '../types';

export interface ToastInputs {
  readonly reads: ReadonlyMap<string, ApprovalRead>;
  readonly shownIDs: ReadonlySet<string>;
  readonly dismissedIDs: ReadonlySet<string>;
}

export function isOpenApproval(item: ApprovalRead): boolean {
  return item.proposal.state === 'pending' || item.proposal.state === 'deferred';
}

// The cards to toast, newest first: each one that was open since this page loaded and that the user
// has not dismissed. A card stays after it is answered, so its outcome shows until it is dismissed.
export function collectToastApprovals(inputs: ToastInputs): ApprovalRead[] {
  return [...inputs.reads.values()]
    .filter(
      (item) =>
        !inputs.dismissedIDs.has(item.proposal.proposalID) &&
        (inputs.shownIDs.has(item.proposal.proposalID) || isOpenApproval(item)),
    )
    .toSorted((older, newer) => (newer.proposal.sequence ?? 0) - (older.proposal.sequence ?? 0));
}

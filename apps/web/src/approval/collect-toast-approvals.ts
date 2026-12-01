import type { ApprovalRead } from '../types';

export interface ToastInputs {
  readonly reads: ReadonlyMap<string, ApprovalRead>;
  readonly shownIDs: ReadonlySet<string>;
  readonly dismissedIDs: ReadonlySet<string>;
}

export function isOpenApproval(item: ApprovalRead): boolean {
  return item.proposal.state === 'pending' || item.proposal.state === 'deferred';
}

// The cards to toast: each one that was open since this page loaded and that the user has not
// dismissed. Open cards come first, newest first, then answered ones, so an answered card shows its
// outcome only while no card waits for an answer.
export function collectToastApprovals(inputs: ToastInputs): ApprovalRead[] {
  return [...inputs.reads.values()]
    .filter(
      (item) =>
        !inputs.dismissedIDs.has(item.proposal.proposalID) &&
        (inputs.shownIDs.has(item.proposal.proposalID) || isOpenApproval(item)),
    )
    .toSorted(
      (older, newer) =>
        Number(isOpenApproval(newer)) - Number(isOpenApproval(older)) ||
        (newer.proposal.sequence ?? 0) - (older.proposal.sequence ?? 0),
    );
}

export interface WaitSettlement {
  readonly family: string;
  readonly outcome: 'approved' | 'declined' | 'lapsed' | 'withdrawn';

  // true when the proposer withdrew the proposal by its own call
  readonly byProposer: boolean;

  // the thread of the settlement record, which is the withdrawer's own on a withdrawal by a proposer
  readonly thread: string | null;
}

// A task that withdraws its own proposal already knows, so the withdrawal must not start a turn with
// nothing unread. An approved action's own outcome wakes the task once the action has run, so the
// approval wakes nothing, as its record does not.
export function isSettlementWaking(settled: WaitSettlement, taskID: string): boolean {
  if (settled.outcome === 'withdrawn') {
    return !settled.byProposer || settled.thread !== taskID;
  }

  return settled.family !== 'action' || settled.outcome !== 'approved';
}

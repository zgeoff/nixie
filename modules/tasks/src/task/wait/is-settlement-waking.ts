export interface WaitSettlement {
  readonly family: string;
  readonly outcome: 'approved' | 'declined' | 'lapsed' | 'withdrawn';
}

// An approved action's own outcome wakes the task once the action has run, so the approval wakes
// nothing, as the approval record itself does not.
export function isSettlementWaking(settled: WaitSettlement): boolean {
  return settled.family !== 'action' || settled.outcome !== 'approved';
}

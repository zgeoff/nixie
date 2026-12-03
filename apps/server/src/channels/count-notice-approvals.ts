export interface ListedApprovals {
  readonly items: readonly { readonly group: string }[];
  readonly unknownOutcomes: readonly unknown[];
}

// The proposals that are open and the unknown outcomes. A deferred proposal counts again once it
// returns, because its group is then no longer deferred.
export function countNoticeApprovals(listed: ListedApprovals): number {
  const open = listed.items.filter((item) => item.group !== 'deferred');

  return open.length + listed.unknownOutcomes.length;
}

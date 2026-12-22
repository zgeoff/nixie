export interface PendingWork {
  isPending: boolean;
}

// Marks the work as soon as it settles. Start it before any wait on the work, so work that settled is
// never read as pending.
export async function markSettled(work: Promise<unknown>, pending: PendingWork): Promise<void> {
  await Promise.allSettled([work]);

  pending.isPending = false;
}

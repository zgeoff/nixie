import type { LedgerEntry, LedgerPosting } from '@heynixie/ledger';
import type { Confirmed, Purchase } from '@heynixie/purchasing';

export type PutOnce = (key: string, posting: LedgerPosting) => Promise<LedgerEntry>;

interface PostingFailure {
  purchase: string;
  error: unknown;
}

// Each confirmed purchase becomes one entry keyed by the purchase ID, so a repeat posts nothing
// new. A failed posting never changes the purchase; closing the link waits for postings in flight
// and reports every failure.
export function postConfirmed(confirmed: Confirmed, putOnce: PutOnce, signal: AbortSignal) {
  signal.throwIfAborted();

  const failures: PostingFailure[] = [];

  const active = new Set<Promise<void>>();

  const writePosting = async (purchase: Purchase): Promise<void> => {
    try {
      await putOnce(purchase.id, {
        memo: `${purchase.merchant}: ${purchase.item}`,
        amount: purchase.amount,
      });
    } catch (error) {
      failures.push({ purchase: purchase.id, error });
    }
  };

  const trackPosting = async (purchase: Purchase): Promise<void> => {
    const posting = writePosting(purchase);

    active.add(posting);

    try {
      await posting;
    } finally {
      active.delete(posting);
    }
  };

  const unsubscribe = confirmed.subscribe(trackPosting);

  return {
    failures: (): readonly PostingFailure[] => failures,
    close: async (): Promise<void> => {
      unsubscribe();

      await Promise.all(active);

      if (failures.length > 0) {
        throw new AggregateError(
          failures.map((failure) => failure.error),
          `ledger posting failed for purchases ${failures.map((failure) => failure.purchase).join(', ')}`,
        );
      }
    },
  };
}

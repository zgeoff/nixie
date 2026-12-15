import type { LedgerEntry, LedgerPosting } from '@heynixie/ledger';
import type { Confirmed, Purchase } from '@heynixie/purchasing';

export type PutOnce = (key: string, posting: LedgerPosting) => Promise<LedgerEntry>;

// Each confirmed purchase becomes one entry keyed by the purchase ID, so a repeat posts nothing new.
export function postConfirmed(confirmed: Confirmed, putOnce: PutOnce, signal: AbortSignal) {
  signal.throwIfAborted();

  const pending = new Set<Promise<void>>();

  const failures: unknown[] = [];

  const writePosting = async (purchase: Purchase): Promise<void> => {
    try {
      await putOnce(purchase.id, {
        memo: `${purchase.merchant}: ${purchase.item}`,
        amount: purchase.amount,
      });
    } catch (error) {
      failures.push(error);
    }
  };

  const unsubscribe = confirmed.subscribe((purchase) => {
    const posting = writePosting(purchase);

    pending.add(posting);
  });

  return {
    idle: async (): Promise<void> => {
      const waiting = [...pending];

      await Promise.all(waiting);

      for (const posting of waiting) {
        pending.delete(posting);
      }
    },
    failures: (): readonly unknown[] => failures,
    close: async (): Promise<void> => {
      unsubscribe();

      await Promise.all(pending);
    },
  };
}

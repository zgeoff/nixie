import type { LedgerEntry, LedgerPosting } from '@heynixie/ledger';
import type { Confirmed, Purchase } from '@heynixie/purchasing';

export type PutOnce = (key: string, posting: LedgerPosting) => Promise<LedgerEntry>;

// Each confirmed purchase becomes one entry keyed by the purchase ID, so a repeat posts nothing
// new. A failed posting never changes the purchase; closing the link reports every failure.
export function postConfirmed(confirmed: Confirmed, putOnce: PutOnce, signal: AbortSignal) {
  signal.throwIfAborted();

  const failures: { purchase: string; error: unknown }[] = [];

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

  const unsubscribe = confirmed.subscribe(writePosting);

  return {
    failures: (): readonly { purchase: string; error: unknown }[] => failures,
    close: (): void => {
      unsubscribe();

      if (failures.length > 0) {
        throw new AggregateError(
          failures.map((failure) => failure.error),
          `ledger posting failed for purchases ${failures.map((failure) => failure.purchase).join(', ')}`,
        );
      }
    },
  };
}

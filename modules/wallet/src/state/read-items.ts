import type { WalletReadTx } from '../types.ts';
import { parseWalletEvent } from './parse-wallet-event.ts';

// What you bought, by the item's ID. One that you forgot, or that nixie can't open, has no entry.
export async function readItems(
  tx: Pick<WalletReadTx, 'db' | 'readPayloads'>,
  itemIDs: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await tx.db
    .selectFrom('wallet_items')
    .selectAll()
    .where('item_id', 'in', itemIDs)
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return new Map(
    rows.flatMap((row) => {
      const opened = payloads.get(row.event_id);

      return opened?.kind === 'present'
        ? [[row.item_id, parseWalletEvent.item(opened.payload)] as const]
        : [];
    }),
  );
}

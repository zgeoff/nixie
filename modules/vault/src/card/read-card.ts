import type { Card, EntrySecrets, VaultReadTx } from '../types.ts';
import { listCards } from './list-cards.ts';

// Null for an entry that is unknown, forgotten or no card.
export async function readCard(
  tx: Pick<VaultReadTx, 'db' | 'readPayloads' | 'wired'>,
  secrets: Pick<EntrySecrets, 'list'>,
  entryID: string,
): Promise<Card | null> {
  const cards = await listCards(tx, secrets);

  return cards.find((card) => card.entry.id === entryID) ?? null;
}

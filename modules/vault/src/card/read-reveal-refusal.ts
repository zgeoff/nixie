import { CARDS_OFF_MESSAGE } from '../constants.ts';
import type { VaultPlan, VaultReadTx } from '../types.ts';

// Why the page may not show what this ref holds now, or null. A card stays closed while the wallet is
// off, and a password never does.
export async function readRevealRefusal(
  tx: Pick<VaultReadTx, 'db'>,
  plan: Pick<VaultPlan, 'takesCards'>,
  ref: string,
): Promise<string | null> {
  if (plan.takesCards) {
    return null;
  }

  const cards = await tx.db
    .selectFrom('vault_entries')
    .select('refs')
    .where('kind', '=', 'card')
    .execute();

  // The column holds each ref as JSON text.
  return cards.some((card) => card.refs.includes(JSON.stringify(ref))) ? CARDS_OFF_MESSAGE : null;
}

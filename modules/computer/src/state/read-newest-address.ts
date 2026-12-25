import type { ReadTx } from '@heynixie/kernel';
import type { ComputerScope } from '../types.ts';
import { readView } from './read-view.ts';

// The page that nixie last saw, or null when the newest view shows none.
export async function readNewestAddress(tx: ReadTx<ComputerScope>): Promise<string | null> {
  const row = await tx.db
    .selectFrom('computer_views')
    .select('view_id')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const view = row === undefined ? null : await readView(tx, row.view_id);

  if (view?.kind === 'screen') {
    return view.front.kind === 'browser' ? view.front.address : null;
  }

  return view?.address ?? null;
}

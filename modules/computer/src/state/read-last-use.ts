import type { ReadTx } from '@heynixie/kernel';
import type { ComputerScope } from '../types.ts';

export interface LastUse {
  readonly seq: number;
  readonly atMs: number;
}

// When the assistant last used the desktop, or null when it never did.
export async function readLastUse(tx: ReadTx<ComputerScope>): Promise<LastUse | null> {
  const view = await tx.db
    .selectFrom('computer_views')
    .select(['seq', 'viewed_at_ms as atMs'])
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const opening = await tx.db
    .selectFrom('computer_openings')
    .select(['seq', 'opened_at_ms as atMs'])
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (view === undefined || opening === undefined) {
    return view ?? opening ?? null;
  }

  return view.seq > opening.seq ? view : opening;
}

import type { Store } from '@heynixie/storage';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';

export interface Installation {
  readonly installationID: string;
  readonly state: 'staged' | 'active';
  readonly createdAtMs: number;
  readonly activatedAtMs: number | null;
  readonly summary: string | null;
}

// The store's installation, or null on a store with none. Call it after a start or a staging has
// migrated the store, since an unmigrated store has no installation table to read.
export function readInstallation(store: Store): Promise<Installation | null> {
  return store.withReadTransaction(async (tx) => {
    const row = await KERNEL_OWNER.toTables(tx)
      .selectFrom('kernel_installation')
      .selectAll()
      .executeTakeFirst();

    if (row === undefined) {
      return null;
    }

    return {
      installationID: row.installation_id,
      state: row.state,
      createdAtMs: row.created_at_ms,
      activatedAtMs: row.activated_at_ms,
      summary: row.summary,
    };
  });
}

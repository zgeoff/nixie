import type { ReadTransaction, Store } from '@heynixie/storage';
import { parsePlainData } from '../act/parse-plain-data.ts';
import type { JsonObject } from '../core-tier/types.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';

export interface ImportSummary {
  readonly sourceFingerprint: string;
  readonly manifest: JsonObject;
}

export interface Installation {
  readonly installationID: string;
  readonly state: 'staged' | 'active';
  readonly createdAtMs: number;
  readonly activatedAtMs: number | null;

  // The summary activation recorded, as the import gave it; null for a fresh install.
  readonly summary: ImportSummary | null;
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
      summary: row.summary === null ? null : parseImportSummary(row.summary),
    };
  });
}

export async function readInstallationState(
  tx: ReadTransaction,
): Promise<'staged' | 'active' | null> {
  const row = await KERNEL_OWNER.toTables(tx)
    .selectFrom('kernel_installation')
    .select('state')
    .executeTakeFirst();

  return row?.state ?? null;
}

function parseImportSummary(text: string): ImportSummary {
  const parsed = parsePlainData(JSON.parse(text));

  if (parsed.kind === 'invalid' || !isImportSummary(parsed.input)) {
    throw new Error('the stored import summary is damaged');
  }

  return parsed.input;
}

export function isImportSummary(value: unknown): value is ImportSummary {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const fingerprint: unknown = Reflect.get(value, 'sourceFingerprint');
  const manifest: unknown = Reflect.get(value, 'manifest');

  return (
    typeof fingerprint === 'string' &&
    typeof manifest === 'object' &&
    manifest !== null &&
    !Array.isArray(manifest)
  );
}

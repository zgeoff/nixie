import type { CheckedTables } from '@heynixie/db/migration';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { KeyStoreTables } from '../types';
import { unwrapCopyKey } from './unwrap-copy-key';

// Only the columns the check reads. A core module cannot import the memory module, so the check
// carries how a version's text is sealed: bound to `<item>/<version>`, under the version's own key,
// else the item's newest generation key below its sequence, else the item ID.
type MemoryCopyTables = CheckedTables<
  Readonly<{
    memory_versions: {
      readonly item_id: string;
      readonly version: number;
      readonly sequence: number;
      readonly sealed: string;
    };
    memory_item_keys: {
      readonly key_id: string;
      readonly item_id: string;
      readonly kind: 'generation' | 'version';
      readonly version: number | null;
      readonly from_sequence: number;
      readonly removed_sequence: number | null;
    };
  }>,
  'memory_versions' | 'memory_item_keys'
>;

export interface MemorySampleResult {
  readonly sampled: number;
  readonly decrypted: number;
  readonly problems: readonly string[];
}

interface MemorySampleRequest {
  readonly deploymentKey: CryptoKey;
  readonly sampleSize: number;
}

// A version whose key a purge removed, or whose key is gone from the key store, reads as forgotten,
// which a copy of a live backup holds legitimately. A key that is present and fails to unwrap, or a
// ciphertext that does not decrypt, is a problem.
export async function decryptMemorySample(
  request: MemorySampleRequest,
  log: Kysely<unknown>,
  keys: Kysely<unknown>,
): Promise<MemorySampleResult> {
  const tables = log.$extendTables<MemoryCopyTables>();

  const versions = await tables
    .selectFrom('memory_versions')
    .select(['item_id', 'version', 'sequence', 'sealed'])
    .orderBy(sql`random()`)
    .limit(request.sampleSize)
    .execute();

  if (versions.length === 0) {
    return { sampled: 0, decrypted: 0, problems: [] };
  }

  const keyRows = await tables
    .selectFrom('memory_item_keys')
    .select(['key_id', 'item_id', 'kind', 'version', 'from_sequence', 'removed_sequence'])
    .where('item_id', 'in', [...new Set(versions.map((row) => row.item_id))])
    .execute();

  const keyIDs = versions.map((row) => pickVersionKeyID(keyRows, row));

  const wrapped = await keys
    .$extendTables<KeyStoreTables>()
    .selectFrom('record_keys')
    .select(['key_id', 'wrapped'])
    .where('key_id', 'in', keyIDs)
    .execute();

  const wrappedByID = new Map(wrapped.map((row) => [row.key_id, row.wrapped]));

  const problems: string[] = [];
  let decrypted = 0;

  for (const [index, row] of versions.entries()) {
    const keyID = keyIDs[index];
    const wrappedKey = keyID === undefined ? undefined : wrappedByID.get(keyID);

    if (keyID === undefined || wrappedKey === undefined || isRemoved(keyRows, keyID)) {
      continue;
    }

    const isDecrypted = await probeVersionDecrypts(request.deploymentKey, wrappedKey, row);

    if (isDecrypted) {
      decrypted += 1;
    } else {
      problems.push(
        `the text of version ${String(row.version)} of memory item ${row.item_id} does not decrypt`,
      );
    }
  }

  return { sampled: versions.length, decrypted, problems };
}

interface ItemKeyRow {
  readonly key_id: string;
  readonly item_id: string;
  readonly kind: 'generation' | 'version';
  readonly version: number | null;
  readonly from_sequence: number;
  readonly removed_sequence: number | null;
}

interface VersionRow {
  readonly item_id: string;
  readonly version: number;
  readonly sequence: number;
  readonly sealed: string;
}

function pickVersionKeyID(rows: readonly ItemKeyRow[], version: VersionRow): string {
  const own = rows.find(
    (row) =>
      row.item_id === version.item_id && row.kind === 'version' && row.version === version.version,
  );

  if (own !== undefined) {
    return own.key_id;
  }

  const [generation] = rows
    .filter(
      (row) =>
        row.item_id === version.item_id &&
        row.kind === 'generation' &&
        row.from_sequence < version.sequence,
    )
    .toSorted((first, second) => second.from_sequence - first.from_sequence);

  return generation?.key_id ?? version.item_id;
}

function isRemoved(rows: readonly ItemKeyRow[], keyID: string): boolean {
  return rows.some((row) => row.key_id === keyID && row.removed_sequence !== null);
}

const ivBytes = 12;

async function probeVersionDecrypts(
  deploymentKey: CryptoKey,
  wrapped: Uint8Array<ArrayBuffer>,
  version: VersionRow,
): Promise<boolean> {
  try {
    const key = await unwrapCopyKey(deploymentKey, wrapped);

    const bytes = new Uint8Array(Buffer.from(version.sealed, 'base64'));

    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.subarray(0, ivBytes),
        additionalData: new TextEncoder().encode(`${version.item_id}/${String(version.version)}`),
      },
      key,
      bytes.subarray(ivBytes),
    );

    return true;
  } catch {
    return false;
  }
}

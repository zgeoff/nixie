import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { decodeErasable } from '../record/decode-erasable';
import type { KeyStoreTables, LogTables } from '../types';
import type { DataStorage } from '../utils/data-storage';
import type { DataFile } from './data-files';
import { dataFiles } from './data-files';
import { decryptMemorySample } from './decrypt-memory-sample';
import { getDataFilePath } from './get-data-file-path';
import { readIntegrityProblems } from './read-integrity-problems';
import { readMissingTables } from './read-missing-tables';
import { unwrapCopyKey } from './unwrap-copy-key';

export interface DatabaseCopiesCheck {
  readonly storage: DataStorage;
  readonly directory: string;
  readonly deploymentKey: CryptoKey;

  // how many records with sealed text, and how many memory versions, the check decrypts each
  readonly sampleSize: number;
}

export type DatabaseCopiesResult =
  | { readonly status: 'passed'; readonly decrypted: number }
  | { readonly status: 'failed'; readonly problems: readonly string[] };

// Opens both copies read-only, so the check never touches the live databases. A record whose key
// is gone reads as forgotten, which a copy of a live backup holds legitimately, so only a key that
// is present and fails, or a sample that decrypts nothing, fails the check.
export async function checkDatabaseCopies(
  check: DatabaseCopiesCheck,
): Promise<DatabaseCopiesResult> {
  const problems: string[] = [];

  for (const file of dataFiles) {
    problems.push(...(await readFileProblems(check, file)));
  }

  if (problems.length > 0) {
    return { status: 'failed', problems };
  }

  const log = check.storage.startDatabase(getDataFilePath(check.directory, 'nixie.db'), {
    readonly: true,
  });

  const keys = check.storage.startDatabase(getDataFilePath(check.directory, 'keys.db'), {
    readonly: true,
  });

  try {
    return await decryptSample(check, log, keys);
  } finally {
    await Promise.all([log.destroy(), keys.destroy()]);
  }
}

const checkedTables: Readonly<Record<DataFile, readonly string[]>> = {
  'nixie.db': ['schema_version', 'records', 'memory_versions', 'memory_item_keys'],
  'keys.db': ['record_keys'],
};

async function readFileProblems(
  check: DatabaseCopiesCheck,
  file: DataFile,
): Promise<readonly string[]> {
  const path = getDataFilePath(check.directory, file);

  const isPresent = await check.storage.files.probeFile(path);

  if (!isPresent) {
    return [`the copy has no ${file}`];
  }

  const integrity = await readIntegrityProblems(check.storage, path);

  if (integrity.length > 0) {
    return integrity.map((line) => `${file} fails its integrity check: ${line}`);
  }

  const missing = await readMissingTables(check.storage, path, checkedTables[file]);

  return missing.length > 0 ? [`${file} holds no ${missing.join(' or ')} table`] : [];
}

async function decryptSample(
  check: DatabaseCopiesCheck,
  log: Kysely<unknown>,
  keys: Kysely<unknown>,
): Promise<DatabaseCopiesResult> {
  const records = await decryptRecordSample(check, log, keys);
  const memory = await decryptMemorySample(check, log, keys);

  const problems = [...records.problems, ...memory.problems];

  if (memory.sampled > 0 && memory.decrypted === 0 && memory.problems.length === 0) {
    problems.push(
      `none of the ${String(memory.sampled)} sampled memory versions has its key in the copy`,
    );
  }

  return problems.length === 0
    ? { status: 'passed', decrypted: records.decrypted + memory.decrypted }
    : { status: 'failed', problems };
}

interface RecordSampleResult {
  readonly decrypted: number;
  readonly problems: readonly string[];
}

async function decryptRecordSample(
  check: DatabaseCopiesCheck,
  log: Kysely<unknown>,
  keys: Kysely<unknown>,
): Promise<RecordSampleResult> {
  const sealed = await log
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'key_id', 'sealed'])
    .where('key_id', 'is not', null)
    .where('sealed', 'is not', null)
    .orderBy(sql`random()`)
    .limit(check.sampleSize)
    .execute();

  const keyIDs = sealed.flatMap((row) => (row.key_id === null ? [] : [row.key_id]));

  const wrapped = await keys
    .$extendTables<KeyStoreTables>()
    .selectFrom('record_keys')
    .select(['key_id', 'wrapped'])
    .where('key_id', 'in', keyIDs)
    .execute();

  const wrappedByID = new Map(wrapped.map((row) => [row.key_id, row.wrapped]));

  const problems: string[] = [];
  let decrypted = 0;

  for (const row of sealed) {
    const wrappedKey = row.key_id === null ? undefined : wrappedByID.get(row.key_id);

    if (row.key_id === null || row.sealed === null || wrappedKey === undefined) {
      continue;
    }

    const isDecrypted = await probeRecordDecrypts(check.deploymentKey, row.key_id, {
      wrapped: wrappedKey,
      sealed: row.sealed,
    });

    if (isDecrypted) {
      decrypted += 1;
    } else {
      problems.push(`the text of record ${String(row.sequence)} does not decrypt`);
    }
  }

  if (sealed.length > 0 && decrypted === 0 && problems.length === 0) {
    problems.push(`none of the ${String(sealed.length)} sampled records has its key in the copy`);
  }

  return { decrypted, problems };
}

interface SealedRecord {
  readonly wrapped: Uint8Array<ArrayBuffer>;
  readonly sealed: Uint8Array<ArrayBuffer>;
}

async function probeRecordDecrypts(
  deploymentKey: CryptoKey,
  keyID: string,
  record: SealedRecord,
): Promise<boolean> {
  try {
    const key = await unwrapCopyKey(deploymentKey, record.wrapped);

    await decodeErasable(key, keyID, record.sealed);

    return true;
  } catch {
    return false;
  }
}

import { readQueryRows } from '@heynixie/db/database';
import { nixieSchema } from '@heynixie/db/migration';
import {
  collectForgetCoverage,
  erasureStartedCodec,
  readExpiredSequences,
} from '@heynixie/log/erasure';
import type { KeyStoreTables, Log, LogTables } from '@heynixie/log/records';
import { parseJSONObject, readRecordKeys } from '@heynixie/log/records';
import { sql } from 'kysely';
import { z } from 'zod';
import type { DataRefusalCode, Refused } from '../types';
import type { ErasureCoverage } from './collect-unaccounted-keys';
import { collectUnaccountedKeys } from './collect-unaccounted-keys';
import type { KeyFacts } from './pick-key-refusal';
import { pickKeyRefusal } from './pick-key-refusal';
import { probeDataFiles } from './probe-data-files';
import { withDataFiles } from './with-data-files';

// Why a data folder may not be opened with this deployment key, or null when it may. It writes
// nothing, so a refusal leaves the folder as it found it.
export async function readDataRefusal(
  dataDir: string,
  deploymentKey: CryptoKey,
): Promise<Refused<DataRefusalCode> | null> {
  if (!(await probeDataFiles(dataDir))) {
    return {
      kind: 'refused',
      code: 'files-missing',
      reason: `the data folder ${dataDir} lacks nixie.db or keys.db`,
    };
  }

  return withDataFiles(dataDir, async (reader) => {
    const version = await readSchemaVersion(reader);

    const shipped = nixieSchema.migrations.length;

    if (version !== shipped) {
      return {
        kind: 'refused',
        code: 'schema-mismatch',
        reason: `the data folder is at schema ${String(version)}, and this build ships schema ${String(shipped)}`,
      };
    }

    const facts = await readKeyFacts({ writer: reader, deploymentKey });

    return pickKeyRefusal(facts);
  });
}

async function readSchemaVersion(reader: Log['writer']): Promise<number | null> {
  const tables = await readQueryRows(
    sql`select name from sqlite_master where type = 'table' and name = 'schema_version'`,
    reader.db,
    z.object({ name: z.string() }),
  );

  if (tables.length === 0) {
    return null;
  }

  const [row] = await readQueryRows(
    sql`select version from schema_version where id = 1`,
    reader.db,
    z.object({ version: z.number() }),
  );

  return row?.version ?? null;
}

const chunkSize = 500;

// Unwraps every stored record key, and counts the keys that records name and the store lacks with
// nothing to account for them.
async function readKeyFacts(log: Pick<Log, 'deploymentKey' | 'writer'>): Promise<KeyFacts> {
  const stored = await log.writer.keys
    .$extendTables<KeyStoreTables>()
    .selectFrom('record_keys')
    .select('key_id')
    .execute();

  const keys = new Map<string, CryptoKey | null>();

  for (let start = 0; start < stored.length; start += chunkSize) {
    const ids = stored.slice(start, start + chunkSize).map((row) => row.key_id);

    const chunk = await readRecordKeys(log, ids);

    for (const [keyID, key] of chunk) {
      keys.set(keyID, key);
    }
  }

  const named = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'key_id', 'thread'])
    .where('key_id', 'is not', null)
    .execute();

  const gone = named.flatMap((row) =>
    row.key_id === null || keys.has(row.key_id)
      ? []
      : [{ sequence: row.sequence, keyID: row.key_id, thread: row.thread }],
  );

  const erasures = gone.length === 0 ? [] : await readErasureCoverages(log);

  const expired = await readExpiredSequences(
    log,
    gone.map((row) => row.sequence),
  );

  const unaccounted = collectUnaccountedKeys(gone, expired, erasures);

  return {
    presentCount: keys.size,
    mismatchedCount: [...keys.values()].filter((key) => key === null).length,
    unaccountedCount: unaccounted.length,
  };
}

// Each erasure that began, other than an expiry, with what it named for removal.
async function readErasureCoverages(log: Pick<Log, 'writer'>): Promise<readonly ErasureCoverage[]> {
  const rows = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'payload'])
    .where('kind', '=', erasureStartedCodec.kind)
    .where(sql`json_extract(payload, '$.kind')`, '!=', 'expiry')
    .execute();

  return rows.map((row) => {
    const capture = erasureStartedCodec.decode(parseJSONObject(row.payload)).capture;

    return { sequence: row.sequence, coverage: collectForgetCoverage([capture]) };
  });
}

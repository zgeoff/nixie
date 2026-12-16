import { readQueryRows } from '@heynixie/db/database';
import { nixieSchema } from '@heynixie/db/migration';
import { isForgetCovered, readExpiredSequences, readForgetCoverage } from '@heynixie/log/erasure';
import type { Log, LogTables } from '@heynixie/log/records';
import { readRecordKeys } from '@heynixie/log/records';
import { sql } from 'kysely';
import { z } from 'zod';
import type { DataRefusalCode, Refused } from '../types';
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

async function readKeyFacts(log: Pick<Log, 'deploymentKey' | 'writer'>): Promise<KeyFacts> {
  const named = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'key_id', 'thread'])
    .where('key_id', 'is not', null)
    .execute();

  const keys = new Map<string, CryptoKey | null>();

  const keyIDs = [...new Set(named.flatMap((row) => (row.key_id === null ? [] : [row.key_id])))];

  for (let start = 0; start < keyIDs.length; start += chunkSize) {
    const chunk = await readRecordKeys(log, keyIDs.slice(start, start + chunkSize));

    for (const [keyID, key] of chunk) {
      keys.set(keyID, key);
    }
  }

  const gone = named.filter((row) => row.key_id !== null && !keys.has(row.key_id));
  const coverage = gone.length === 0 ? null : await readForgetCoverage(log);

  const expired = await readExpiredSequences(
    log,
    gone.map((row) => row.sequence),
  );

  const unaccounted = gone.filter(
    (row) =>
      !expired.has(row.sequence) &&
      (coverage === null || !isForgetCovered(row.key_id, row.thread, coverage)),
  );

  return {
    presentCount: keys.size,
    mismatchedCount: [...keys.values()].filter((key) => key === null).length,
    unaccountedCount: unaccounted.length,
  };
}

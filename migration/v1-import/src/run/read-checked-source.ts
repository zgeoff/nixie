import type { Refusal, V1Source } from '../extension/types.ts';
import { collectKeyStates } from '../history/collect-key-states.ts';
import type { KeyState } from '../history/collect-key-states.ts';
import { collectUnkeyedForgets } from '../history/collect-unkeyed-forgets.ts';
import { historyTables } from '../history/history-tables.ts';
import { collectHistoryDamage } from '../source/collect-history-damage.ts';
import { collectSourceRefusals } from '../source/collect-source-refusals.ts';
import { collectTableInventory } from '../source/collect-table-inventory.ts';
import type { SealedOpener } from '../source/create-sealed-opener.ts';
import { readV1Snapshot } from '../source/read-v1-snapshot.ts';
import type { V1Snapshot } from '../source/read-v1-snapshot.ts';
import type { V1Database } from '../source/types.ts';
import { v1Tables } from '../source/v1-tables.ts';
import { pickGoneKey } from './pick-gone-key.ts';
import type { GoneKeys } from './pick-gone-key.ts';
import { readOpenedRecords } from './read-opened-records.ts';
import { describeError, refuse } from './refuse.ts';
import type { CheckedSource, ImportRun, Refused, V1Copies } from './types.ts';

// Reads the private copy and runs every source check and every feature importer's check. Returns
// what the import writes from, or every reason it cannot.
// After these v1 records, v1 removes earlier transcript or summary keys on the same thread.
const sessionMarkKinds: ReadonlySet<string> = new Set([
  'model.transcript_opened',
  'model.session_invalidated',
]);

export async function readCheckedSource(
  run: ImportRun,
  databases: V1Copies,
): Promise<CheckedSource | Refused> {
  let snapshot: V1Snapshot;

  try {
    snapshot = readV1Snapshot(databases.nixie, databases.keys);
  } catch (error) {
    return refuse([
      { code: 'source-damaged', detail: `the source does not read as v1: ${describeError(error)}` },
    ]);
  }

  const damage = collectHistoryDamage(snapshot.records, snapshot.attachments);

  if (damage.length > 0) {
    return refuse(damage);
  }

  const sealedRecords = snapshot.records.flatMap((record) =>
    record.keyID === null
      ? []
      : [
          {
            sequence: record.sequence,
            kind: record.kind,
            thread: record.thread,
            keyID: record.keyID,
          },
        ],
  );

  const keyStates = collectKeyStates(sealedRecords, {
    presentKeyIDs: new Set(snapshot.wrappedKeys.keys()),
    erasures: snapshot.finishedErasures,
    expiredKeys: snapshot.expiredKeys,
    legacyForgets: snapshot.legacyForgets,
    sessionMarks: snapshot.records.filter((record) => sessionMarkKinds.has(record.kind)),
    threads: new Map(snapshot.records.map((record) => [record.sequence, record.thread])),
  });

  const allStates = new Map([
    ...keyStates,
    ...collectUnkeyedForgets(snapshot.records, snapshot.finishedErasures, snapshot.legacyForgets),
  ]);

  const opened = await readOpenedRecords(snapshot, keyStates, run.opener);

  if (opened.unreadable.length > 0 && opened.unreadable.length === opened.attempted) {
    return refuse([
      {
        code: 'key-wrong',
        detail: 'the deployment key opens no sealed record; pass the key file of this v1 install',
      },
    ]);
  }

  const claims = {
    importers: new Map<string, readonly string[]>([
      ['history', historyTables],
      ...run.importers.map((importer): [string, readonly string[]] => [
        importer.name,
        importer.tables,
      ]),
    ]),
    catalog: v1Tables,
  };

  const refusals: Refusal[] = collectSourceRefusals(snapshot, keyStates, opened.unreadable, claims);

  if (opened.malformed.length > 0) {
    refusals.push({
      code: 'source-damaged',
      detail: `${String(opened.malformed.length)} records open with their key but do not hold v1 content (first: sequence ${String(opened.malformed[0])}); restore nixie.db from a backup`,
    });
  }

  const goneKeys = {
    recordKeyIDs: new Set(snapshot.records.flatMap((record) => record.keyID ?? [])),
    forgottenKeyIDs: collectKeyIDsIn(snapshot.records, keyStates, 'forgotten'),
    discardedKeyIDs: collectKeyIDsIn(snapshot.records, keyStates, 'discarded'),
  };

  const source = buildV1Source(snapshot, databases.nixie, run.opener, goneKeys);

  if (refusals.length === 0) {
    for (const importer of run.importers) {
      const found = await importer.check(source);

      refusals.push(...found);
    }
  }

  if (refusals.length > 0) {
    return refuse(refusals);
  }

  const tables = collectTableInventory(snapshot.tableRowCounts, claims.importers, claims.catalog);

  return {
    kind: 'checked',
    snapshot,
    keyStates: allStates,
    opened: opened.records,
    source,
    tables: tables.entries,
  };
}

function collectKeyIDsIn(
  records: V1Snapshot['records'],
  keyStates: ReadonlyMap<number, KeyState>,
  kind: KeyState['kind'],
): ReadonlySet<string> {
  return new Set(
    records.flatMap((record) =>
      record.keyID !== null && keyStates.get(record.sequence)?.kind === kind ? [record.keyID] : [],
    ),
  );
}

// A feature's own sealed values open through the same opener and wrapped keys as the history.
function buildV1Source(
  snapshot: V1Snapshot,
  nixie: V1Database,
  opener: SealedOpener,
  keys: GoneKeys,
): V1Source {
  return {
    head: { recordedAtMs: snapshot.records.at(-1)?.recordedAtMs ?? 0 },
    all: (text, ...params) => nixie.all(text, ...params),
    get: (text, ...params) => nixie.get(text, ...params),
    openSealed: async (keyID, sealed, additionalData) => {
      const wrapped = snapshot.wrappedKeys.get(keyID);

      if (wrapped === undefined) {
        return pickGoneKey(keyID, keys);
      }

      const opened = await opener.open(keyID, wrapped, sealed, additionalData);

      return opened.kind === 'open' ? { kind: 'open', bytes: opened.bytes } : opened;
    },
    openKept: (keyID, column) => {
      const wrapped = snapshot.wrappedKeys.get(keyID);

      return wrapped === undefined
        ? Promise.resolve(pickGoneKey(keyID, keys))
        : opener.openKept(keyID, wrapped, column);
    },
  };
}

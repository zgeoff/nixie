import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ReadTransaction } from '@heynixie/storage';
import { MESSAGE_SUBJECT_TYPE } from '@heynixie/threads/import';
import type {
  FeatureImporter,
  ImportReport,
  Refusal,
  StagedStore,
  TableAccount,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildMemoryRecords } from './build-memory-records.ts';
import type { RecordIdentity, UncitedRecord } from './build-memory-records.ts';
import { collectMemoryMismatches } from './collect-memory-mismatches.ts';
import { collectRowAccounts } from './collect-row-accounts.ts';
import { readOpenedValues } from './open/read-opened-values.ts';
import { collectMemoryPlan } from './plan/collect-memory-plan.ts';
import { readStagedItems } from './read-staged-items.ts';
import { readV1MemoryRows } from './read-v1-memory-rows.ts';
import type { Gone, MemoryPlan, V1MemoryRows } from './types.ts';

// The v1 tables whose rows the import keeps nothing of, each with the reason.
const SKIPPED_TABLES = [
  { table: 'memory_proposals', reason: 'settled proposals; each accepted one is a version' },
  { table: 'memory_proposal_merges', reason: 'merges of settled proposals' },
  { table: 'memory_notice_entries', reason: 'v1 notices of memory changes to the model' },
  { table: 'memory_change_notices', reason: 'v1 notices of memory changes to the model' },
  { table: 'memory_forgotten_evidence', reason: 'forgotten evidence, read as a forgotten source' },
  { table: 'memory_evidence_purges', reason: 'finished purges; the versions they kept arrive' },
] as const;

const MEMORY_TABLES = [
  'memory_items',
  'memory_versions',
  'memory_labels',
  'memory_item_keys',
  ...SKIPPED_TABLES.map((entry) => entry.table),
];

// Imports v1 memory items with their IDs, short IDs, version numbers, labels, final pin and
// retirement, and cited sources. It claims no moment table, so a source with moments refuses.
export function v1Memory(): FeatureImporter {
  return {
    name: 'memory',
    tables: MEMORY_TABLES,
    check: async (source) => {
      const missing = readMissingRefusals(source);

      if (missing.length > 0) {
        return missing;
      }

      const read = await readPlan(source);

      return read.plan.refusals;
    },
    run: (source, target) => runMemoryImport(source, target),
    verify: async (source, target) => {
      const missing = readMissingRefusals(source);

      if (missing.length > 0) {
        return missing.map((refusal) => ({ what: refusal.code, detail: refusal.detail }));
      }

      const read = await readPlan(source);

      if (read.plan.refusals.length > 0) {
        return read.plan.refusals.map((refusal) => ({
          what: refusal.code,
          detail: refusal.detail,
        }));
      }

      const itemIDs = [...read.plan.items, ...read.plan.inaccessible].map((item) => item.itemID);

      const staged = await target.read(async (tx, log) => ({
        items: await readStagedItems(tx, log, itemIDs),
        citable: await readCitable(tx, log, target, read.plan),
      }));

      return collectMemoryMismatches(read.plan, staged.items, read.rows.items, staged.citable);
    },
  };
}

// Every v1 release creates each memory table in its schema migrations, so a source without one is
// damaged, and check refuses it before any write instead of failing on the first read.
function readMissingRefusals(source: V1Source): readonly Refusal[] {
  const present = new Set(
    source
      .all("SELECT name FROM sqlite_master WHERE type = 'table'")
      .flatMap((row) =>
        typeof row === 'object' && row !== null && 'name' in row && typeof row.name === 'string'
          ? [row.name]
          : [],
      ),
  );

  const missing = MEMORY_TABLES.filter((table) => !present.has(table));

  return missing.length === 0
    ? []
    : [
        {
          code: 'source-damaged',
          detail: `the v1 source has no ${missing.join(', ')} table, which every v1 release creates. Restore the v1 data from a backup taken by v1, and import again.`,
        },
      ];
}

interface ReadPlan {
  readonly rows: V1MemoryRows;
  readonly plan: MemoryPlan;
}

async function readPlan(source: V1Source): Promise<ReadPlan> {
  const rows = readV1MemoryRows(source);

  const opened = await readOpenedValues(rows, source.openSealed);

  const plan = collectMemoryPlan({
    items: rows.items,
    versions: rows.versions,
    labels: rows.labels,
    records: rows.records,
    openProposals: rows.openProposals,
    openPurges: rows.purgingItemIDs.size,
    bridges: rows.bridges,
    texts: opened.texts,
    labelValues: opened.labelValues,
  });

  return { rows, plan };
}

async function runMemoryImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const read = await readPlan(source);

  const plan = read.plan;

  const identity = await target.read((tx, log) => readIdentity(tx, log, target, plan));

  const built = buildMemoryRecords(plan, identity);

  if (built.refusals.length > 0) {
    return refuseImport(built.refusals);
  }

  const result = await target.write((tx, log) => importEvents(tx, log, built.records));

  if (result.kind === 'refused') {
    return refuseImport([
      {
        code: 'memory-log-refused',
        detail: `the event log refused an imported memory event (${result.reason}): ${result.detail}; fix the item in v1, stop it and import again`,
      },
    ]);
  }

  const skipped = SKIPPED_TABLES.map((entry) => ({
    table: entry.table,
    reason: entry.reason,
    rows: readRowCount(source, entry.table),
  }));

  const accounts = collectRowAccounts(read.rows, plan);

  return {
    counts: collectMemoryCounts(plan, built.uncited),
    accounted: {
      ...accounts.accounted,
      ...Object.fromEntries(skipped.map((entry) => [entry.table, skippedAccount(entry.rows)])),
    },
    excluded: [
      ...accounts.excluded,
      ...skipped.map((entry) => ({ table: entry.table, rows: entry.rows, reason: entry.reason })),
    ].filter((entry) => entry.rows > 0),
  };
}

// What each cited v1 record is in v2, and when each forgotten version's history was erased. A
// threaded record that is no message has no subject memory can cite.
async function readIdentity(
  tx: ReadTransaction,
  log: EventLog,
  target: StagedStore,
  plan: MemoryPlan,
): Promise<RecordIdentity> {
  const cites = new Map<
    number,
    { readonly type: `${string}.${string}`; readonly id: string } | null
  >();

  const erasedAt = new Map<number, number | null>();

  for (const item of plan.items) {
    for (const version of item.versions) {
      for (const sequence of version.citedSequences) {
        if (!cites.has(sequence)) {
          const cite = await readCite(tx, log, target.eventIDOf(sequence));

          cites.set(sequence, cite);
        }
      }

      if (version.content.kind === 'gone' && version.content.gone === 'forgotten') {
        const envelope = await log.readEnvelope(tx, target.eventIDOf(version.sequence));

        const erasedAtMs = envelope?.payload.kind === 'erased' ? envelope.payload.erasedAtMs : null;

        erasedAt.set(version.sequence, erasedAtMs);
      }
    }
  }

  return {
    actors: target.actors,
    citeOf: (sequence) => cites.get(sequence) ?? null,
    erasedAtOf: (sequence) => erasedAt.get(sequence) ?? null,
    newID: () => crypto.randomUUID(),
  };
}

const HISTORY_RECORD_TYPE = 'history.record';

async function readCite(tx: ReadTransaction, log: EventLog, eventID: string) {
  const message = { type: MESSAGE_SUBJECT_TYPE, id: eventID } as const;

  const state = await log.readSubjectState(tx, message);

  if (state !== 'unknown') {
    return message;
  }

  const envelope = await log.readEnvelope(tx, eventID);

  return envelope?.subject.type === HISTORY_RECORD_TYPE
    ? ({ type: HISTORY_RECORD_TYPE, id: envelope.subject.id } as const)
    : null;
}

function refuseImport(refusals: readonly Refusal[]): ImportReport {
  return { counts: {}, accounted: {}, excluded: [], refusals };
}

// A table the import keeps nothing of, so every row it holds is skipped.
function readRowCount(source: V1Source, table: string): number {
  const row = source.get(`SELECT count(*) AS rows FROM ${table}`);
  const rows: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'rows') : 0;

  return typeof rows === 'number' ? rows : 0;
}

// Live, forgotten and left-out items apart, and each version and label revision whose value is
// gone by why: lost with its key, discarded by v1 cleanup, or forgotten. Each v1 record a version
// cited with no v2 subject to cite counts once, with the versions that cited it by its sequence.
function collectMemoryCounts(
  plan: MemoryPlan,
  uncited: readonly UncitedRecord[],
): Readonly<Record<string, number>> {
  const versions = plan.items.flatMap((item) => item.versions);

  const countGone = (gone: Gone) =>
    versions.filter((version) => version.content.kind === 'gone' && version.content.gone === gone)
      .length;

  const bySequence = Map.groupBy(uncited, (cite) => cite.sequence);

  return {
    'memory.items': plan.items.filter((item) => !item.isForgotten).length,
    'memory.forgotten': plan.items.filter((item) => item.isForgotten).length,
    'memory.inaccessible': plan.inaccessible.length,
    'memory.versions': versions.length,
    'memory.versionsLost': countGone('lost'),
    'memory.versionsDiscarded': countGone('discarded'),
    'memory.versionsForgotten': countGone('forgotten'),
    'memory.versionsPurged': countGone('purged'),
    'memory.labelsRemoved': countLabels(plan, 'removed'),
    'memory.labelsDiscarded': countLabels(plan, 'discarded'),
    'memory.labelsLost': countLabels(plan, 'lost'),
    'memory.uncitedRecords': bySequence.size,
    ...Object.fromEntries(
      [...bySequence].map(([sequence, cites]) => [
        `memory.uncitedRecord:${String(sequence)}`,
        cites.length,
      ]),
    ),
  };
}

function countLabels(plan: MemoryPlan, gone: 'removed' | 'discarded' | 'lost'): number {
  return plan.items.reduce((sum, item) => sum + item.labelsGone[gone].length, 0);
}

function skippedAccount(skipped: number): TableAccount {
  return { kind: 'rows', imported: 0, skipped, pending: 0, unrepresentable: 0 };
}

// The cited v1 records that have a v2 subject to cite, which verify expects each version to cite.
async function readCitable(
  tx: ReadTransaction,
  log: EventLog,
  target: StagedStore,
  plan: MemoryPlan,
): Promise<ReadonlySet<number>> {
  const citable = new Set<number>();

  const sequences = new Set(
    plan.items.flatMap((item) => item.versions.flatMap((version) => version.citedSequences)),
  );

  for (const sequence of sequences) {
    const cite = await readCite(tx, log, target.eventIDOf(sequence));

    if (cite !== null) {
      citable.add(sequence);
    }
  }

  return citable;
}

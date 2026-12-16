import { importEvents } from '@heynixie/events/import';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildMemoryEvents } from './build-memory-events.ts';
import { collectMemoryMismatches } from './collect-memory-mismatches.ts';
import { readOpenedValues } from './open/read-opened-values.ts';
import { collectMemoryPlan } from './plan/collect-memory-plan.ts';
import { readV1MemoryRows } from './read-v1-memory-rows.ts';
import type { MemoryPlan, OpenSealed } from './types.ts';

// Imports v1 memory items with their IDs, versions, labels, pins, retirements and cited events; a
// forgotten item arrives forgotten. It claims no moment table, so a source with moments refuses.
export function v1Memory(openSealed: OpenSealed): FeatureImporter {
  return {
    name: 'memory',
    tables: [
      'memory_items',
      'memory_versions',
      'memory_labels',
      'memory_item_keys',
      'memory_evidence_purges',
      'memory_proposals',
      'memory_proposal_merges',
      'memory_notice_entries',
      'memory_change_notices',
      'memory_forgotten_evidence',
    ],
    check: async (source) => {
      const plan = await readPlan(source, openSealed);

      return plan.refusals;
    },
    run: (source, target) => runMemoryImport(source, target, openSealed),
    verify: (source, target) => readMismatches(source, target, openSealed),
  };
}

async function readPlan(source: V1Source, openSealed: OpenSealed): Promise<MemoryPlan> {
  const rows = readV1MemoryRows(source);

  const opened = await readOpenedValues(rows, openSealed);

  return collectMemoryPlan({
    items: rows.items,
    versions: rows.versions,
    labels: rows.labels,
    records: rows.records,
    openProposals: rows.openProposals,
    openPurges: rows.purgingItemIDs.size,
    texts: opened.texts,
    labelValues: opened.labelValues,
  });
}

// Settled proposals, notices and the forgotten-evidence marks carry nothing v2 keeps: a settled
// proposal lives on as the version it made, notices were v1's prompt state, and forgotten evidence
// already reads as blanked quotes.
const excluded = [
  { table: 'memory_proposals', reason: 'settled proposals; each accepted one is a version' },
  { table: 'memory_proposal_merges', reason: 'merges of settled proposals' },
  { table: 'memory_notice_entries', reason: 'v1 notices of memory changes to the model' },
  { table: 'memory_change_notices', reason: 'v1 notices of memory changes to the model' },
  { table: 'memory_forgotten_evidence', reason: 'forgotten evidence, read as blanked quotes' },
];

async function runMemoryImport(
  source: V1Source,
  target: StagedStore,
  openSealed: OpenSealed,
): Promise<ImportReport> {
  const plan = await readPlan(source, openSealed);

  if (plan.refusals.length > 0) {
    return { counts: {}, excluded: [] };
  }

  const records = buildMemoryEvents(
    plan,
    readIdentity(target, () => crypto.randomUUID()),
  );

  const result = target.transaction((sql, log) => importEvents(sql, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported memory event (${result.reason}): ${result.detail}`,
    );
  }

  const kept = plan.items.filter((item) => !item.isForgotten);

  return {
    counts: {
      'memory.items': kept.length,
      'memory.forgotten': plan.items.length - kept.length,
      'memory.versions': plan.items.reduce((sum, item) => sum + item.versions.length, 0),
      'memory.quotes': kept.reduce(
        (sum, item) =>
          sum + item.versions.reduce((inner, version) => inner + version.quotes.length, 0),
        0,
      ),
    },
    excluded: excluded.map((entry) => ({
      table: entry.table,
      rows: readRowCount(source, entry.table),
      reason: entry.reason,
    })),
  };
}

function readIdentity(target: StagedStore, newID: () => string) {
  return {
    actors: target.actors,
    eventIDOf: (sequence: number) => target.eventIDOf(sequence),
    erasedAtOf: (sequence: number) =>
      target.transaction((sql, log) => {
        const event = log.readEvent(sql, target.eventIDOf(sequence));

        return event?.payload.kind === 'erased' ? event.payload.erasedAtMs : null;
      }),
    newID,
  };
}

function readRowCount(source: V1Source, table: string): number {
  const row = source.get(`SELECT count(*) AS rows FROM ${table}`);
  const rows = typeof row === 'object' && row !== null ? Reflect.get(row, 'rows') : 0;

  return typeof rows === 'number' ? rows : 0;
}

async function readMismatches(
  source: V1Source,
  target: StagedStore,
  openSealed: OpenSealed,
): Promise<readonly Mismatch[]> {
  const plan = await readPlan(source, openSealed);

  if (plan.refusals.length > 0) {
    return plan.refusals.map((refusal: Refusal) => ({
      what: refusal.code,
      detail: refusal.detail,
    }));
  }

  const rows = readV1MemoryRows(source);

  const projected = target.transaction((sql) =>
    plan.items.map((item) => ({
      itemID: item.itemID,
      row: sql.get(
        'SELECT short_id, state, version, is_pinned, subject FROM memory_items WHERE item_id = ?',
        item.itemID,
      ),
    })),
  );

  return collectMemoryMismatches(rows.items, projected);
}

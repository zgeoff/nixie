import type { StagedImport } from '@heynixie/core/import';
import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import type { Sql } from '@heynixie/storage';
import type { FeatureImporter, ImportReport, Mismatch, StagedStore } from '../extension/types.ts';
import {
  buildHistoryImports,
  historySystemActorID,
  pickEventIDs,
} from '../history/build-history-imports.ts';
import { collectHistoryMismatches } from '../history/collect-history-mismatches.ts';
import type { ReadBack } from '../history/collect-history-mismatches.ts';
import { excludedTables } from '../history/history-tables.ts';
import { refuse } from './refuse.ts';
import type { CheckedSource, Imported, Refused } from './types.ts';

export type Written = Omit<Imported, 'installationID'>;

const batchSize = 500;

// Writes the actors, then v1 history, then each feature importer's state into the staged store,
// and verifies all of it before anything is activated.
export async function writeImport(
  staged: StagedImport,
  importers: readonly FeatureImporter[],
  checked: CheckedSource,
): Promise<Written | Refused> {
  const actors = { ownerID: crypto.randomUUID(), assistantID: crypto.randomUUID() };

  staged.transaction((sql) => {
    for (const role of ['owner', 'assistant'] as const) {
      staged.actor(sql, { actorID: role === 'owner' ? actors.ownerID : actors.assistantID, role });
    }
  });

  const eventIDs = pickEventIDs(checked.snapshot.records, () => crypto.randomUUID());

  const records = buildHistoryImports({
    records: checked.snapshot.records,
    eventIDs,
    keyStates: checked.keyStates,
    opened: checked.opened,
    actors,
  });

  for (let start = 0; start < records.length; start += batchSize) {
    const batch = records.slice(start, start + batchSize);
    const result = staged.transaction((sql, log) => importEvents(sql, log, batch));

    if (result.kind === 'refused') {
      return refuse([
        { code: 'staging-failed', detail: `history: ${result.reason}: ${result.detail}` },
      ]);
    }
  }

  const target: StagedStore = {
    transaction: (work) => staged.transaction(work),
    eventIDOf: (sequence) => {
      const eventID = eventIDs.get(sequence);

      if (eventID === undefined) {
        throw new Error(`no v1 record has sequence ${String(sequence)}`);
      }

      return eventID;
    },
    actors: { ...actors, systemID: historySystemActorID },
  };

  const reports: ImportReport[] = [];

  for (const importer of importers) {
    const report = await importer.run(checked.source, target);

    reports.push(report);
  }

  const checks = staged.transaction((sql, log) =>
    records.map((record) => ({ record, read: readBack(sql, log, record) })),
  );

  const erasedByImporters = new Set(reports.flatMap((report) => report.erasedHistory ?? []));

  const mismatches: Mismatch[] = collectHistoryMismatches(checks, erasedByImporters);

  for (const importer of importers) {
    const found = await importer.verify(checked.source, target);

    mismatches.push(...found);
  }

  if (mismatches.length > 0) {
    return refuse(
      mismatches.map((mismatch) => ({
        code: 'verify-failed',
        detail: `${mismatch.what}: ${mismatch.detail}`,
      })),
    );
  }

  return buildWritten(checked, records, reports);
}

function readBack(sql: Sql, log: EventLog, record: ImportRecord): ReadBack {
  const attachments = record.content.kind === 'present' ? (record.content.attachments ?? []) : [];

  return {
    envelope: log.readEvent(sql, record.eventID),
    payload: log.readPayload(sql, record.eventID),
    attachments: attachments.map((attachment) => log.readAttachment(sql, attachment.attachmentID)),
  };
}

function buildWritten(
  checked: CheckedSource,
  records: readonly ImportRecord[],
  reports: readonly ImportReport[],
): Written {
  const rowsOf = (table: string) => checked.snapshot.tableRowCounts.get(table) ?? 0;

  const excluded = [
    ...[...excludedTables].map(([table, reason]) => ({ table, rows: rowsOf(table), reason })),
    {
      table: 'tasks',
      rows: rowsOf('tasks'),
      reason: "the v1 conversation's own task row; v2's conversation needs none",
    },
    ...reports.flatMap((report) => report.excluded),
  ];

  const counts: Record<string, number> = {
    'history.events': records.length,
    'history.erased': records.filter((record) => record.content.kind === 'erased').length,
  };

  for (const report of reports) {
    Object.assign(counts, report.counts);
  }

  return {
    kind: 'imported',
    head: checked.snapshot.records.at(-1)?.sequence ?? null,
    counts,
    excluded: excluded.filter((entry) => entry.rows > 0),
  };
}

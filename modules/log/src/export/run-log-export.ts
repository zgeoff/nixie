import type { ExportColumn, ExportValue } from '@heynixie/db/database';
import { writeExportFile } from '@heynixie/db/database';
import { readRecords } from '../record/read-records';
import type { Log, LogRecord, LogTables } from '../types';
import { pickTextStatus } from './pick-text-status';
import { readForgetCoverage } from './read-forget-coverage';
import { readRecordKeyIDs } from './read-record-key-ids';
import type { ExportTextStatus, ForgetCoverage } from './types';

export interface LogExport {
  readonly records: number;

  // the records whose free text the file leaves null, because its key is gone or unreadable
  readonly gaps: number;
}

const exportTable = 'records';

const exportColumns: readonly ExportColumn[] = [
  { name: 'sequence', type: 'integer' },
  { name: 'short_id', type: 'text' },
  { name: 'recorded_at', type: 'text' },
  { name: 'kind', type: 'text' },
  { name: 'thread', type: 'text' },
  { name: 'parent', type: 'integer' },
  { name: 'step_key', type: 'text' },
  { name: 'content_source', type: 'text' },
  { name: 'decision', type: 'text' },
  { name: 'approval', type: 'text' },
  { name: 'payload', type: 'text' },
  { name: 'text', type: 'text' },
  { name: 'text_status', type: 'text' },
];

// Writes every record the log holds when the export starts into a new SQLite file, with the free
// text of each record decrypted. A record whose text is forgotten, expired or unreadable keeps its
// envelope and payload, and the file holds a null text with the reason in text_status.
export async function runLogExport(log: Log, path: string): Promise<LogExport> {
  const lastSequence = await readLastSequence(log);
  const coverage = await readForgetCoverage(log);

  const counts = { gaps: 0 };

  const records = await writeExportFile(path, {
    table: exportTable,
    columns: exportColumns,
    rows: readRows(log, lastSequence, coverage, counts),
  });

  return { records, gaps: counts.gaps };
}

async function readLastSequence(log: Log): Promise<number> {
  const row = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((builder) => builder.fn.max('sequence').as('last'))
    .executeTakeFirst();

  return row?.last ?? 0;
}

interface GapCount {
  gaps: number;
}

const pageSize = 500;

async function* readRows(
  log: Log,
  lastSequence: number,
  coverage: ForgetCoverage,
  counts: GapCount,
): AsyncGenerator<readonly ExportValue[]> {
  let after = 0;

  while (after < lastSequence) {
    const page = await readRecords(log, {
      afterSequence: after,
      beforeSequence: lastSequence + 1,
      limit: pageSize,
    });

    if (page.length === 0) {
      return;
    }

    const keyIDs = await readRecordKeyIDs(
      log,
      page.flatMap((entry) =>
        entry.record.erasable.status === 'shredded' ? [entry.record.sequence] : [],
      ),
    );

    for (const entry of page) {
      const record = entry.record;

      const status = pickTextStatus(
        {
          erasable: record.erasable,
          keyID: keyIDs.get(record.sequence) ?? null,
          thread: record.thread,
        },
        coverage,
      );

      if (status === 'shredded' || status === 'expired' || status === 'unreadable') {
        counts.gaps += 1;
      }

      yield toExportRow(record, status);
    }

    after = page.at(-1)?.record.sequence ?? lastSequence;
  }
}

function toExportRow(record: LogRecord, status: ExportTextStatus): readonly ExportValue[] {
  const shortID = record.payload['shortID'];

  return [
    record.sequence,
    typeof shortID === 'string' ? shortID : null,
    record.recordedAt.toISOString(),
    record.kind,
    record.thread,
    record.parent,
    record.stepKey,
    record.contentSource,
    record.decision === null ? null : JSON.stringify(record.decision),
    record.approval === null ? null : JSON.stringify(record.approval),
    JSON.stringify(record.payload),
    record.erasable.status === 'readable' ? JSON.stringify(record.erasable.fields) : null,
    status,
  ];
}

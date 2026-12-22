import { EXPORT_COLUMNS } from './constants.ts';
import { readLogPage } from './read-log-page.ts';
import { toExportRow } from './to-export-row.ts';
import type { ExportCounts, ExportRules, ExportValue, LogSource } from './types.ts';

interface ExportRange {
  // The newest event when the export started. A later one stays out.
  readonly headSeq: number;
  readonly signal: AbortSignal;

  // Gets the counts so far after each page.
  readonly onCounted: (counts: ExportCounts) => void;
}

// Each event's values in the order of the columns, oldest first. Each page is a transaction of its
// own, and a stop ends the reading before the next one.
export async function* readExportRows(
  source: LogSource,
  rules: ExportRules,
  range: ExportRange,
): AsyncGenerator<readonly ExportValue[]> {
  let afterSeq = 0;
  let counts: ExportCounts = { events: 0, gaps: 0, withheld: 0 };

  for (;;) {
    range.signal.throwIfAborted();

    const page = await readLogPage(source, { afterSeq, throughSeq: range.headSeq });

    const last = page.at(-1);

    if (last === undefined) {
      return;
    }

    const rows = page.map((event) => toExportRow(event, rules));

    for (const row of rows) {
      yield EXPORT_COLUMNS.map((column) => row[column.name]);
    }

    counts = {
      events: counts.events + rows.length,
      gaps:
        counts.gaps +
        rows.filter((row) => row.payload_status === 'erased' || row.payload_status === 'damaged')
          .length,
      withheld: counts.withheld + rows.filter((row) => row.payload_status === 'withheld').length,
    };

    range.onCounted(counts);

    afterSeq = last.outline.seq;
  }
}

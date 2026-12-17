import type { JournalLine } from './parse-journal-line.ts';

// Sorts what the journal child printed by kind, each in the order it was printed.
export function collectPrinted(lines: readonly JournalLine[]) {
  return {
    results: lines.flatMap((line) => (line.kind === 'result' ? [line.result] : [])),
    prepared: lines.flatMap((line) => (line.kind === 'prepared' ? [line.noteID] : [])),
    notices: lines.flatMap((line) =>
      line.kind === 'notice'
        ? [{ actionID: line.actionID, result: line.result, outcome: line.outcome }]
        : [],
    ),
    rows: lines.flatMap((line) => (line.kind === 'rows' ? [line.rows] : [])),
  };
}

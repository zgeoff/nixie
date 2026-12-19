import type { OnceLine } from './parse-once-line.ts';

// Sorts what the once child printed by kind, each in the order it was printed.
export function collectPrinted(lines: readonly OnceLine[]) {
  return {
    results: lines.flatMap((line) => (line.kind === 'result' ? [line.result] : [])),
    prepared: lines.flatMap((line) => (line.kind === 'prepared' ? [line.noteID] : [])),
    holding: lines.flatMap((line) => (line.kind === 'holding' ? [line.at] : [])),
    notices: lines.flatMap((line) =>
      line.kind === 'notice'
        ? [{ actionID: line.actionID, result: line.result, outcome: line.outcome }]
        : [],
    ),
    rows: lines.flatMap((line) => (line.kind === 'rows' ? [line.rows] : [])),
  };
}

import { isRecord } from '@zgeoff/std';

// oxlint exits 1 with an empty diagnostics list when it finds no files to lint, so an empty list
// alone doesn't prove a clean run. Returns the code of each rule that fired, once and sorted.
export function pickLintCodes(exitCode: number, output: string): string[] {
  const report: unknown = JSON.parse(output);

  const diagnostics =
    isRecord(report) && Array.isArray(report['diagnostics']) ? report['diagnostics'] : [];

  const codes = diagnostics.map((diagnostic: unknown) =>
    isRecord(diagnostic) ? String(diagnostic['code']) : 'unknown',
  );

  if (exitCode !== 0 && codes.length === 0) {
    return [`oxlint exited ${exitCode} with no diagnostics`];
  }

  return [...new Set(codes)].toSorted();
}

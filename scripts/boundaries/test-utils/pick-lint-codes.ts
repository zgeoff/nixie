import { isRecord } from '@zgeoff/std';

// oxlint exits 1 with an empty diagnostics list, or with a notice before its JSON, when it finds no
// files to lint, so neither proves a clean run. Returns the code of each rule that fired, once and
// sorted.
export function pickLintCodes(exitCode: number, output: string): string[] {
  const report = parseReport(output);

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

// A clean run always prints JSON, so output that doesn't parse counts as no diagnostics, and the
// exit status decides.
function parseReport(output: string): unknown {
  try {
    return JSON.parse(output);
  } catch {
    return null;
  }
}

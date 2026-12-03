export interface SuiteVerdict {
  readonly exitCode: number;
  readonly error: string | null;
}

// Every test of the lane skips when NIXIE_SDK_CONTRACT is not 1 or the credential is empty, and
// bun test exits 0 on a run with every test skipped. So a lane that passed proves nothing until its
// JUnit report shows at least one test that passed.
export function buildSuiteVerdict(laneExitCode: number, report: string | null): SuiteVerdict {
  if (laneExitCode !== 0) {
    return { exitCode: laneExitCode, error: null };
  }

  if (report === null) {
    return {
      exitCode: 1,
      error: 'The lane passed but wrote no JUnit report, so no probe is known to have run.',
    };
  }

  const totals = parseReportTotals(report);

  if (totals === null) {
    return {
      exitCode: 1,
      error:
        'The lane passed but its JUnit report has no test totals, so no probe is known to have run.',
    };
  }

  if (totals.tests - totals.failures - totals.skipped === 0) {
    return {
      exitCode: 1,
      error: `The lane passed with no test run: ${totals.skipped} of ${totals.tests} tests skipped. Check that the job sets NIXIE_SDK_CONTRACT to 1 and that the OPENROUTER_API_KEY secret is not empty.`,
    };
  }

  return { exitCode: 0, error: null };
}

interface ReportTotals {
  readonly tests: number;
  readonly failures: number;
  readonly skipped: number;
}

// bun test's JUnit report opens with one testsuites element that holds the totals of the whole run.
function parseReportTotals(report: string): ReportTotals | null {
  const root = /<testsuites\b[^>]*>/u.exec(report)?.[0];

  if (root === undefined) {
    return null;
  }

  const tests = findCount(root, 'tests');
  const failures = findCount(root, 'failures');
  const skipped = findCount(root, 'skipped');

  if (tests === null || failures === null || skipped === null) {
    return null;
  }

  return { tests, failures, skipped };
}

function findCount(element: string, name: string): number | null {
  const value = new RegExp(`\\s${name}="(\\d+)"`, 'u').exec(element)?.[1];

  return value === undefined ? null : Number(value);
}

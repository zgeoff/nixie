import { toSettledResult } from '@zgeoff/std';

export interface FailedRow<Row> {
  readonly row: Row;
  readonly error: unknown;
}

// Runs one action for each row in turn, so one that fails leaves the rest done. Returns those that
// failed.
export async function runEach<Row>(
  rows: readonly Row[],
  run: (row: Row) => Promise<unknown>,
): Promise<readonly FailedRow<Row>[]> {
  const failed: FailedRow<Row>[] = [];

  for (const row of rows) {
    const ended = await toSettledResult(run(row));

    if (ended.status === 'rejected') {
      failed.push({ row, error: ended.reason });
    }
  }

  return failed;
}

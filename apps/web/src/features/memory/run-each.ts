import { toSettledResult } from '@zgeoff/std';

export interface FailedRow<Row> {
  readonly row: Row;

  // null for a row that a stop left untried
  readonly error: unknown;
}

export interface RunEachOptions {
  // Whether this failure would meet the rows after it too, so they stay untried.
  readonly isStop?: (error: unknown) => boolean;

  // Told after each row that is done, with how many are.
  readonly onDone?: (count: number) => void;

  // Leaves the rows not yet tried once it aborts.
  readonly signal?: AbortSignal;
}

// Runs one action for each row in turn, so one that fails leaves the rest done. Returns those that
// are not done.
export async function runEach<Row>(
  rows: readonly Row[],
  run: (row: Row) => Promise<unknown>,
  options: RunEachOptions = {},
): Promise<readonly FailedRow<Row>[]> {
  const failed: FailedRow<Row>[] = [];

  for (const [index, row] of rows.entries()) {
    const ended = await toSettledResult(run(row));

    if (ended.status === 'fulfilled') {
      options.onDone?.(index + 1 - failed.length);
    } else {
      failed.push({ row, error: ended.reason });
    }

    const isStopped = ended.status === 'rejected' && options.isStop?.(ended.reason) === true;

    if (isStopped || options.signal?.aborted === true) {
      const untried = rows.slice(index + 1).map((left) => ({ row: left, error: null }));

      return [...failed, ...untried];
    }
  }

  return failed;
}

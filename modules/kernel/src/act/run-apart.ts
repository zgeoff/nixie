import { describeError } from './describe-error.ts';

// Runs each piece of work in turn, whether or not one before it failed, then throws what failed. A
// single failure is thrown as it is.
export async function runApart(works: readonly (() => Promise<void>)[]): Promise<void> {
  const failures: unknown[] = [];

  for (const work of works) {
    try {
      await work();
    } catch (error) {
      failures.push(error);
    }
  }

  if (failures.length === 1) {
    throw failures[0];
  }

  if (failures.length > 1) {
    const reasons = new Set(failures.map((failure) => describeError(failure)));

    throw new AggregateError(failures, [...reasons].join('; '));
  }
}

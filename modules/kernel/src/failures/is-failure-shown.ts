import type { FailingWorker } from '../types.ts';

// One failure alone often passes by the next try, so it shows from the second in a row. An index that
// stopped has no next try, so it shows at once.
export function isFailureShown(failure: FailingWorker): boolean {
  return failure.untilRestart === true || failure.times >= 2;
}

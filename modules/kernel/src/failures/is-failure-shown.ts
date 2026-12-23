import type { FailingWorker } from '../types.ts';

// One failure alone often passes by the next try, so it shows from the second in a row. A
// projection that stopped or needs a rebuild, and work that nothing tries again, has no next try, so
// it shows at once.
export function isFailureShown(failure: FailingWorker): boolean {
  return (
    failure.untilRestart === true ||
    failure.needsRebuild === true ||
    failure.notRetried === true ||
    failure.times >= 2
  );
}

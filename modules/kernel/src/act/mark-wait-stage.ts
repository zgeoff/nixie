import type { WaitMarks, WaitStage } from './types.ts';

// Records the step about to run. An abandoned transaction's work can still resume after the store
// gave up on it, so the record stops at the step that was running then.
export function markWaitStage(marks: WaitMarks | null, stage: WaitStage | null): void {
  if (marks !== null && !marks.signal.aborted) {
    marks.current = stage;
  }
}

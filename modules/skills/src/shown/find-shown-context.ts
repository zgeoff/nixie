import type { StepRunRef } from '@heynixie/tasks/task';
import { parseStepRunID } from '@heynixie/tasks/task';
import type { ToolRun } from '@heynixie/tools/definition';

export interface ShownContext {
  readonly contextKey: string;
  readonly thread: string;

  // null for a call in no step, such as a worker's
  readonly step: StepRunRef | null;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

// A turn's calls carry the session's random key, which a compaction replaces, and a worker's calls
// carry the worker's own random run ID. A key that is no UUID is a legacy `opening-<sequence>` key,
// and a sequence never keys a stored row.
export function findShownContext(run: ToolRun): ShownContext | null {
  const contextKey = run.session?.key ?? run.runID;

  if (!uuidPattern.test(contextKey)) {
    return null;
  }

  return {
    contextKey,
    thread: run.thread,
    step: run.stepRunID === undefined ? null : parseStepRunID(run.stepRunID),
  };
}

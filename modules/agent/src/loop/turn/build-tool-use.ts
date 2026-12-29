import type { JsonObject } from '@heynixie/kernel';
import type { ToolSpec, ToolUse } from '../../types.ts';
import type { ToolUseRef } from '../state/types.ts';
import { collectCompactionRecords } from './collect-compaction-records.ts';
import { collectSeenResults } from './collect-seen-results.ts';
import { getUseKey } from './get-use-key.ts';
import type { StepRun } from './types.ts';

// What the model asked for, and the tools it had when it asked.
export interface ReadToolUse {
  readonly input: JsonObject;
  readonly loaded: readonly ToolSpec[] | null;
}

export function buildToolUse(run: StepRun, ref: ToolUseRef, read: ReadToolUse): ToolUse {
  const request = run.records.findLast((record) => record.kind === 'request-started');

  const shown =
    request?.purpose === 'compaction'
      ? collectCompactionRecords(run.records, request.turnID)
      : run.records;

  return {
    threadID: run.thread.threadID,
    toolUseID: getUseKey(run.records, ref.id),
    name: ref.name,
    input: read.input,
    loaded: read.loaded,
    ...collectSeenResults(shown),
    zone: run.runtime.timeZone,
    signal: run.ctx.signal,
  };
}

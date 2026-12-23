import type { JsonObject } from '@heynixie/kernel';
import type { ToolUse } from '../../types.ts';
import type { ToolUseRef } from '../state/types.ts';
import { collectSeenResults } from './collect-seen-results.ts';
import { getUseKey } from './get-use-key.ts';
import type { StepRun } from './types.ts';

export function buildToolUse(run: StepRun, ref: ToolUseRef, input: JsonObject): ToolUse {
  return {
    threadID: run.thread.threadID,
    toolUseID: getUseKey(run.records, ref.id),
    name: ref.name,
    input,
    ...collectSeenResults(run.records),
    zone: run.runtime.timeZone,
    signal: run.ctx.signal,
  };
}

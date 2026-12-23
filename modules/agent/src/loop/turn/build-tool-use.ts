import type { JsonObject } from '@heynixie/kernel';
import type { ToolUse } from '../../types.ts';
import type { ToolUseRef } from '../state/types.ts';
import { collectSeenResults } from './collect-seen-results.ts';
import type { StepRun } from './types.ts';

export function buildToolUse(run: StepRun, ref: ToolUseRef, input: JsonObject): ToolUse {
  return {
    threadID: run.thread.threadID,
    toolUseID: ref.id,
    name: ref.name,
    input,
    ...collectSeenResults(run.records),
    signal: run.ctx.signal,
  };
}

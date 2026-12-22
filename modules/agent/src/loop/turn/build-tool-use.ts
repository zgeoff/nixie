import type { JsonObject } from '@heynixie/kernel';
import type { ToolUse } from '../../types.ts';
import type { CallRef } from '../state/types.ts';
import { collectSeenResults } from './collect-seen-results.ts';
import type { StepRun } from './types.ts';

export function buildToolUse(run: StepRun, call: CallRef, input: JsonObject): ToolUse {
  return {
    threadID: run.thread.threadID,
    toolUseID: call.id,
    name: call.name,
    input,
    ...collectSeenResults(run.records),
    signal: run.ctx.signal,
  };
}

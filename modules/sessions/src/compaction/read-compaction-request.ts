import type { CompactionRequest } from '@heynixie/compaction';
import type { SessionPoint } from '@heynixie/wire/guest';
import { formatMessageTime } from '../message/format-message-time';
import { readDeferredTools } from '../session/read-deferred-tools';
import { renderSessionPrompt } from '../session/render-session-prompt';
import type { SessionStep } from '../types';

export interface CompactionCause {
  readonly resume: SessionPoint;
  readonly trigger: CompactionRequest['trigger'];
  readonly contextSize: number | null;
}

export async function readCompactionRequest(
  step: SessionStep,
  cause: CompactionCause,
): Promise<CompactionRequest> {
  const run = step.run;

  const now = new Date(run.context.clock.now());

  const ownerName = run.memorySettings.ownerName;

  return {
    taskID: step.input.taskID,
    resume: cause.resume,
    trigger: cause.trigger,
    contextSize: cause.contextSize,
    failures: step.marks.compactionFailures,
    signal: step.signal,
    systemPrompt: renderSessionPrompt(run.frame, {
      taskID: step.input.taskID,
      persona: step.definitions.persona,
      skillCatalog: step.skillCatalog,
      ownerName,
      messaging: run.messaging,
      prompts: step.definitions.prompts,
      report: step.input.run?.opened.report ?? null,
      deferredTools: await readDeferredTools(run),
    }),
    at: formatMessageTime(now, null, { defaultZone: run.defaultZone, now }),
    ownerName,
    prompts: step.definitions.prompts,
  };
}

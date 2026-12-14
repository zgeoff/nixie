import { readDeferredTools } from '../session/read-deferred-tools';
import { renderSessionPrompt } from '../session/render-session-prompt';
import type { SessionStep } from '../types';

// The system prompt that the step's opening holds and that each turn start hashes, with the values
// the older step's turn context renders it from, and no memory read.
export async function readLoopSystemPrompt(step: SessionStep): Promise<string> {
  const run = step.run;

  return renderSessionPrompt(run.frame, {
    taskID: step.input.taskID,
    conversationClockEnabled: run.loop?.conversationClockEnabled === true,
    canSetReminder: run.loop?.canSetReminder !== false,
    persona: step.definitions.persona,
    skillCatalog: step.skillCatalog,
    ownerName: run.memorySettings.ownerName,
    messaging: run.messaging,
    prompts: step.definitions.prompts,
    report: step.input.run?.opened.report ?? null,
    deferredTools: await readDeferredTools(run),
  });
}

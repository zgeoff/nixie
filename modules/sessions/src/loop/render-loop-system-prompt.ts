import type { DeferredToolGroup } from '@heynixie/prompts';
import { renderSessionPrompt } from '../session/render-session-prompt';
import type { SessionStep } from '../types';

// The loop hashes this prompt on each turn and stores it when it opens a transcript.
export function renderLoopSystemPrompt(
  step: SessionStep,
  groups: readonly DeferredToolGroup[] | undefined,
): string {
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
    deferredTools: run.frame.kind === 'conversation' ? groups : undefined,
  });
}

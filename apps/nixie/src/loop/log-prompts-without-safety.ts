import type { PromptWithoutSafety } from '@heynixie/instructions';
import type { Log } from '@heynixie/kernel';

// One line for every prompt whose safety part is replaced or left out, and none when there is none.
export function logPromptsWithoutSafety(log: Log, prompts: readonly PromptWithoutSafety[]): void {
  if (prompts.length > 0) {
    log(
      'prompts.safety_missing',
      { prompts: prompts.map((entry) => `${entry.prompt} ${entry.safety}`).join(', ') },
      'warn',
    );
  }
}

import type { InstructionsOptions, PromptRegistry } from '../types.ts';
import { buildSessionPrompt } from './build-session-prompt.ts';
import { taskPrompt } from './task-prompt.ts';

export function buildPromptRegistry(options: InstructionsOptions): PromptRegistry {
  return { session: buildSessionPrompt(options), task: taskPrompt };
}

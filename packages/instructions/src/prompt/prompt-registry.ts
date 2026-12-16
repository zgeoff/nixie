import type { PromptContexts, PromptEntry, PromptID } from '../types.ts';
import { sessionPrompt } from './session-prompt.ts';
import { taskPrompt } from './task-prompt.ts';

export const promptRegistry: { readonly [ID in PromptID]: PromptEntry<PromptContexts[ID]> } = {
  session: sessionPrompt,
  task: taskPrompt,
};

export const PROMPT_IDS = ['session', 'task'] as const satisfies readonly PromptID[];

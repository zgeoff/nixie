import type { PromptContexts, PromptEntry, PromptID } from '../types';
import { compactionPrompt } from './compaction-prompt';
import { sessionPrompt } from './session-prompt';
import { taskPrompt } from './task-prompt';

export const promptRegistry: { readonly [ID in PromptID]: PromptEntry<PromptContexts[ID]> } = {
  session: sessionPrompt,
  compaction: compactionPrompt,
  task: taskPrompt,
};

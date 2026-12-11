import type { PromptID } from '../types';

export const promptIDs = ['session', 'compaction', 'task'] as const satisfies readonly PromptID[];

import type { PromptID } from '../types';

export const promptIDs = ['session', 'compaction', 'task'] as const satisfies readonly PromptID[];

// A persona is a file the owner can review alongside prompt changes, never a template.
export const promptTargets = [...promptIDs, 'persona'] as const;

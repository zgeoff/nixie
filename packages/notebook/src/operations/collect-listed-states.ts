import type { NoteState } from '../types.ts';

export interface ListedFilter {
  readonly states: readonly NoteState[];
  readonly isPrivateListed: boolean;
}

// The note states and privacy a list or find may return, before any note is opened. current keeps
// active notes; all adds retired ones and, for the assistant, forgotten ones. Only the assistant
// sees private notes.
export function collectListedStates(role: string, include: 'current' | 'all'): ListedFilter {
  const isAssistant = role === 'assistant';

  if (include === 'current') {
    return { states: ['active'], isPrivateListed: isAssistant };
  }

  return {
    states: isAssistant ? ['active', 'retired', 'forgotten'] : ['active', 'retired'],
    isPrivateListed: isAssistant,
  };
}

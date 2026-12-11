import type { ConversationRun } from '../types';

// the profile's context window, or null when it sets none
export function pickContextWindow(profile: ConversationRun['profile']['profile']): number | null {
  return 'contextTokens' in profile ? profile.contextTokens : null;
}

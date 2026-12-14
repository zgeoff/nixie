import type { FoundReminder } from '../reminder/read-reminder-by-short-id';

export const inactiveSentences = {
  cancelled: 'That reminder was cancelled, so it cannot change.',
  fired: 'That one-time reminder already fired, so it cannot change.',
} as const;

export function pickInactiveSentence(found: FoundReminder): string | null {
  return found.state === 'active' ? null : inactiveSentences[found.state];
}

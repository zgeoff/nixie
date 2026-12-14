import type { FoundReminder } from '../reminder/read-reminder-by-short-id';

const inactiveSentences = {
  cancelled: 'That reminder was cancelled, so it cannot change.',
  fired: 'That one-time reminder already fired, so it cannot change.',
  skipped: 'That one-time reminder was skipped, so it cannot change.',
} as const;

interface InactiveReminder {
  readonly state: keyof typeof inactiveSentences;
}

export function pickInactiveSentence(found: InactiveReminder): string;
export function pickInactiveSentence(found: Pick<FoundReminder, 'state'>): string | null;

export function pickInactiveSentence(found: Pick<FoundReminder, 'state'>): string | null {
  return found.state === 'active' ? null : inactiveSentences[found.state];
}

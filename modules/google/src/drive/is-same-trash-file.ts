import type { GmailCard } from '../gmail/gmail-card';

export function isSameTrashFile(expected: GmailCard, current: GmailCard): boolean {
  return Object.entries(current).every(([field, value]) => expected[field] === value);
}

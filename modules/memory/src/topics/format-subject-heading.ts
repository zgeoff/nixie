import { match } from 'ts-pattern';
import type { MemorySubject } from '../types.ts';

export function formatSubjectHeading(subject: MemorySubject, ownerName: string): string {
  return match(subject)
    .with('owner', () => `About ${ownerName}:`)
    .with('shared', () => `Between you and ${ownerName}:`)
    .with('self', () => 'About yourself, in your own words:')
    .exhaustive();
}

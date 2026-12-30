import { match } from 'ts-pattern';
import type { MemorySubject } from '../types.ts';
import { flattenText } from '../utils/flatten-text.ts';

// about names the agent that notes about itself are about, when that isn't the reader.
export function formatSubjectHeading(
  subject: MemorySubject,
  ownerName: string,
  about: string | null = null,
): string {
  return match(subject)
    .with('owner', () => `About ${ownerName}:`)
    .with('shared', () => `Between you and ${ownerName}:`)
    .with('self', () =>
      about === null
        ? 'About yourself, in your own words:'
        : `About ${flattenText(about)}, in its own words:`,
    )
    .exhaustive();
}

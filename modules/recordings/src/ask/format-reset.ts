import { match } from 'ts-pattern';
import type { Period } from '../types.ts';

// When a spent allowance starts again. A week starts on Monday, and a month's reset gives its date.
export function formatReset(period: Period, resetsOn: string): string {
  return match(period)
    .with('day', () => 'Resets at midnight.')
    .with('week', () => 'Resets on Monday.')
    .with('month', () => {
      const date = new Date(`${resetsOn}T00:00:00Z`).toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      });

      return `Resets on ${date}.`;
    })
    .exhaustive();
}

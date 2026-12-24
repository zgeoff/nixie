import { match } from 'ts-pattern';
import { formatDate } from './format-date.ts';
import type { ShownTool } from './types.ts';

// Why a tool makes no call now, and when it goes on.
export function formatFull(full: NonNullable<ShownTool['full']>): string {
  if (full.resetsOn === null) {
    return 'It is off until you raise its allowance.';
  }

  const used = match(full.period)
    .with('day', () => "It has used today's allowance.")
    .with('week', () => "It has used this week's allowance.")
    .with('month', () => "It has used this month's allowance.")
    .exhaustive();

  return `${used} It works again on ${formatDate(full.resetsOn)}.`;
}

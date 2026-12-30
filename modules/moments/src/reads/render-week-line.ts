import type { WeekCount } from './read-week-count.ts';

export function renderWeekLine(count: WeekCount): string {
  const verb = count.waitingForReflection === 1 ? 'is' : 'are';

  const waiting =
    count.waitingForReflection === 0
      ? ''
      : ` ${String(count.waitingForReflection)} ${verb} waiting for a reflection.`;

  return `Moments kept this week: ${String(count.total)}.${waiting}`;
}

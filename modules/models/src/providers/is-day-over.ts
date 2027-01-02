import { DAY_MS } from '../copies/constants.ts';

// Whether a key's last day, such as 2027-09-01, has ended in UTC.
export function isDayOver(lastDay: string | null | undefined, nowMs: number): boolean {
  return typeof lastDay === 'string' && Date.parse(`${lastDay}T00:00:00Z`) + DAY_MS <= nowMs;
}

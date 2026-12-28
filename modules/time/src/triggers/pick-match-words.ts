import { formatTiming } from '@heynixie/timers';
import type { z } from 'zod';
import type { atMatch, repeatsMatch } from './time-offers.ts';

type TimeMatch = z.infer<typeof atMatch> | z.infer<typeof repeatsMatch>;

export function pickMatchWords(match: TimeMatch, zone: string): string | null {
  return formatTiming(match, zone);
}

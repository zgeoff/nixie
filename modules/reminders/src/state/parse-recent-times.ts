import { z } from 'zod';

const storedTimes = z.array(z.int());

export function parseRecentTimes(recentMs: string): readonly number[] {
  return storedTimes.parse(JSON.parse(recentMs));
}

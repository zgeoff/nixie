import { buildDayStart } from '@heynixie/clock';
import { z } from 'zod';

export const retireAtInput = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export const retireAtDescription =
  'When to retire the note automatically, at midnight in the deployment time zone on a date such as 2027-04-03 or a timestamp with its offset. You can restore it with notebook.unretire.';

export function parseRetireAt(value: string, zone: string): number {
  return value.includes('T') ? Date.parse(value) : buildDayStart(value, zone);
}

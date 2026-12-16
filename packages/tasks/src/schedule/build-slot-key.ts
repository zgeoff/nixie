import type { LocalDate } from '../zone/types.ts';
import { formatLocalDate } from './format-local-date.ts';

// The key of a fire of a calendar frequency: the local date and time of the slot, so a change of
// zone between fires never fires one local date twice.
export function buildSlotKey(jobID: string, date: LocalDate, clockTime: string): string {
  return `${jobID}|${formatLocalDate(date)}T${clockTime}`;
}

import type { ReminderArrival } from '../types.ts';

export function formatArrival(arrival: ReminderArrival): string {
  const words =
    arrival.name === null || arrival.note === null
      ? ["Reminder: its words can't be read."]
      : [`Reminder: ${arrival.note}`, `Name: ${arrival.name}`];

  const late = arrival.late === null ? '' : `, and came ${arrival.late} late`;

  return [...words, `It was set for ${arrival.setFor}${late}.`].join('\n');
}

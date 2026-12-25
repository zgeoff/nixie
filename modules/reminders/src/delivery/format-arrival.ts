export interface ReminderArrival {
  readonly name: string | null;
  readonly note: string | null;
  readonly setFor: string;
  readonly late: string | null;
}

export function formatArrival(arrival: ReminderArrival): string {
  const words =
    arrival.name === null || arrival.note === null
      ? ["Reminder: its words can't be read."]
      : [`Reminder: ${arrival.note}`, `Name: ${arrival.name}`];

  const late = arrival.late === null ? '' : `, and came ${arrival.late} late`;

  return [...words, `It was set for ${arrival.setFor}${late}.`].join('\n');
}

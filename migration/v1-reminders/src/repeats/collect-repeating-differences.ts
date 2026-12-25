import { toCanonicalJSON } from '../plan/parse-reminder-records.ts';
import type { StagedEvent } from '../types.ts';

export interface RepeatingEvents {
  // the reminder's events that the import wrote, its set first
  readonly imported: readonly StagedEvent[];

  // the reminder's events that the conversion wrote after them
  readonly converted: readonly StagedEvent[];

  // the events of its repeat on the timers
  readonly repeats: readonly StagedEvent[];
}

// The conversion sets a repeating reminder's timer through one edit, which leaves its words and its
// schedule as they were imported.
export function collectRepeatingDifferences(events: RepeatingEvents): readonly string[] {
  const [edit] = events.converted;
  const kinds = events.converted.map((event) => event.kind);
  const sets = events.repeats.filter((event) => event.kind === 'timers.repeat-set').length;
  const repeatDifferences = sets === 1 ? [] : [`has ${sets} repeats on the timers, expected 1`];

  if (kinds.length !== 1 || edit?.kind !== 'reminders.edited') {
    return [
      `has [${kinds.join(', ')}] from the conversion, expected [reminders.edited]`,
      ...repeatDifferences,
    ];
  }

  const set = events.imported[0]?.payload ?? null;

  return toCanonicalJSON(edit.payload) === toCanonicalJSON(set)
    ? repeatDifferences
    : ['its reminders.edited differs from v1 in payload', ...repeatDifferences];
}

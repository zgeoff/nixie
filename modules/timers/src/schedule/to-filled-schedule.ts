import type { RepeatSchedule } from './types.ts';

// The schedule with the start date it counts from, and its times in order with none twice. A start
// date of its own stands.
export function toFilledSchedule(given: RepeatSchedule, starts: string): RepeatSchedule {
  const at = given.repeat.at === undefined ? {} : { at: [...new Set(given.repeat.at)].toSorted() };

  return { ...given, repeat: { ...given.repeat, ...at, starts: given.repeat.starts ?? starts } };
}

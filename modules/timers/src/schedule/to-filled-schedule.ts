import type { RepeatSchedule } from './types.ts';

// The schedule with its times in order and none twice, and with the start date it counts from. A
// start date of its own stands. Every hour counts from no date, and one filled in would hold the
// repeat back until that day begins in a zone further west.
export function toFilledSchedule(given: RepeatSchedule, starts: string): RepeatSchedule {
  const at = given.repeat.at === undefined ? {} : { at: [...new Set(given.repeat.at)].toSorted() };
  const filled = { ...given.repeat, ...at };
  const isEveryHour = filled.frequency === 'hourly' && (filled.interval ?? 1) === 1;

  return {
    ...given,
    repeat: isEveryHour ? filled : { ...filled, starts: given.repeat.starts ?? starts },
  };
}

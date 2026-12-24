import type { Repeat, RepeatSchedule } from './types.ts';

// The schedule with the start date it counts from, and its times in order with none twice. A start
// date of its own stands.
export function toFilledSchedule(given: RepeatSchedule, starts: string): RepeatSchedule {
  const at = given.repeat.at === undefined ? {} : { at: [...new Set(given.repeat.at)].toSorted() };
  const filled = { ...given.repeat, ...at };

  return {
    ...given,
    repeat: hasNoStart(filled) ? filled : { ...filled, starts: given.repeat.starts ?? starts },
  };
}

// Every hour or every minute counts from no date. One filled in would hold the repeat back until
// that day begins in a zone further west.
function hasNoStart(repeat: Repeat): boolean {
  const isElapsed = repeat.frequency === 'hourly' || repeat.frequency === 'minutely';

  return isElapsed && (repeat.interval ?? 1) === 1 && repeat.starts === undefined;
}

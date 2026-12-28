import type { Schedule } from '@heynixie/timers';
import { pickTimerKey } from './pick-timer-key.ts';

export function pickRepeatKey(
  waitID: string,
  schedule: Schedule,
  digest: (text: string) => string,
  stored: string | undefined,
): string {
  const key = pickTimerKey(waitID, schedule, digest);

  if (stored === undefined || stored === key) {
    return key;
  }

  return stored === `${waitID}/${digest(formatLegacySchedule(schedule))}` ? stored : key;
}

// Older waits fingerprinted the selectors in input order and omitted the start date.
function formatLegacySchedule(schedule: Schedule): string {
  const repeat = schedule.repeat;
  const isEveryHour = repeat.frequency === 'hourly' && (repeat.interval ?? 1) === 1;

  return JSON.stringify([
    repeat.frequency,
    repeat.interval ?? 1,
    (repeat.byDay ?? []).map((day) =>
      typeof day === 'string' ? [day, null] : [day.day, day.nth ?? null],
    ),
    repeat.byMonthDay ?? null,
    repeat.byMonth ?? null,
    repeat.at === undefined ? null : [...new Set(repeat.at)].toSorted(),
    isEveryHour ? null : '',
    schedule.hours === undefined ? null : [schedule.hours.from, schedule.hours.until],
    schedule.zone,
    schedule.catchUp,
  ]);
}

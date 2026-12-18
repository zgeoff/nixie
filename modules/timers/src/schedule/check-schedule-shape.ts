import type { RepeatSchedule } from './types.ts';

export interface ScheduleRefusal {
  readonly code:
    | 'AT_REQUIRED'
    | 'AT_NOT_ALLOWED'
    | 'NTH_NOT_ALLOWED'
    | 'BY_MONTH_DAY_NOT_ALLOWED'
    | 'STARTS_REQUIRED'
    | 'NO_FIRE'
    | 'MIN_GAP'
    | 'IDLE_NEEDS_HOURS';

  // the field the refusal is about, such as repeat.at
  readonly path: string;

  // what to change, in a sentence
  readonly sentence: string;
}

// Pure, with no clock. Refuses the fields of a schedule that never go together, each with a code,
// a path and a fix.
export function checkScheduleShape(schedule: RepeatSchedule): ScheduleRefusal | null {
  const repeat = schedule.repeat;

  if (schedule.idleMinutes !== undefined && schedule.hours === undefined) {
    return {
      code: 'IDLE_NEEDS_HOURS',
      path: 'idleMinutes',
      sentence:
        'idleMinutes waits within hours, and skips the run once they end: add hours, such as { "from": "09:00", "until": "17:00" }, or drop idleMinutes.',
    };
  }

  const isElapsed = repeat.frequency === 'minutely' || repeat.frequency === 'hourly';

  if (!isElapsed && repeat.at === undefined) {
    return {
      code: 'AT_REQUIRED',
      path: 'repeat.at',
      sentence: `A ${repeat.frequency} schedule needs the times of day it fires: add repeat.at, such as ["09:00"].`,
    };
  }

  if (isElapsed && repeat.at !== undefined) {
    return {
      code: 'AT_NOT_ALLOWED',
      path: 'repeat.at',
      sentence: `A ${repeat.frequency} schedule fires on a count of ${repeat.frequency === 'hourly' ? 'hours' : 'minutes'}, so drop repeat.at. To limit it to a part of the day, set hours, or use a daily schedule with repeat.at.`,
    };
  }

  const hasNth = (repeat.byDay ?? []).some(
    (entry) => typeof entry === 'object' && entry.nth !== undefined,
  );

  if (hasNth && repeat.frequency !== 'monthly' && repeat.frequency !== 'yearly') {
    return {
      code: 'NTH_NOT_ALLOWED',
      path: 'repeat.byDay',
      sentence: `A ${repeat.frequency} schedule cannot name the nth weekday of a month. Drop nth, or set frequency to monthly.`,
    };
  }

  if (repeat.byMonthDay !== undefined && repeat.frequency === 'weekly') {
    return {
      code: 'BY_MONTH_DAY_NOT_ALLOWED',
      path: 'repeat.byMonthDay',
      sentence:
        'A weekly schedule fires on weekdays, so drop repeat.byMonthDay, or set frequency to monthly.',
    };
  }

  return repeat.starts === undefined ? checkStartsRequired(repeat) : null;
}

// The schedules that count from a start date or take a day from it. Filling that date with the day
// of the edit would move them on each edit, so the date is never a default for these.
function checkStartsRequired(repeat: RepeatSchedule['repeat']): ScheduleRefusal | null {
  const hasDays = (repeat.byDay ?? []).length > 0 || (repeat.byMonthDay ?? []).length > 0;

  const reason =
    (repeat.interval ?? 1) > 1
      ? 'An interval above 1 counts from a start date'
      : pickImplicitDayReason(repeat, hasDays);

  if (reason === null) {
    return null;
  }

  return {
    code: 'STARTS_REQUIRED',
    path: 'repeat.starts',
    sentence: `${reason}: add repeat.starts, such as "2026-11-23".`,
  };
}

function pickImplicitDayReason(repeat: RepeatSchedule['repeat'], hasDays: boolean): string | null {
  if (repeat.frequency === 'weekly' && (repeat.byDay ?? []).length === 0) {
    return 'A weekly schedule with no byDay fires on the weekday of its start date';
  }

  if ((repeat.frequency === 'monthly' || repeat.frequency === 'yearly') && !hasDays) {
    return `A ${repeat.frequency} schedule with no byDay or byMonthDay fires on the day of its start date`;
  }

  return null;
}

import { buildZoneParts } from '../zone/build-zone-parts.ts';
import type { LocalDate } from '../zone/types.ts';
import { getWeekday } from './get-weekday.ts';
import type { ByDay, Repeat, Schedule } from './types.ts';

// The words of a timing, such as "every weekday at 09:00 (Europe/Lisbon)". The zone is the one that
// owner means now. A schedule that names its own zone reads "(always Europe/Lisbon)", so it never
// reads like one that follows the owner.
export function formatTiming(
  timing: { readonly schedule: Schedule } | { readonly at: number },
  zone: string,
): string {
  if ('at' in timing) {
    const parts = buildZoneParts(timing.at, zone);
    const time = `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;

    return `once on ${formatDate(parts)} ${String(parts.year)} at ${time} (${zone})`;
  }

  const schedule = timing.schedule;

  const parts = [
    formatCadence(schedule.repeat),
    formatTimes(schedule.repeat),
    schedule.hours === undefined
      ? ''
      : `between ${schedule.hours.from} and ${schedule.hours.until}`,
    formatStart(schedule.repeat),
  ];

  const words = parts.filter((part) => part !== '').join(' ');
  const missed = schedule.catchUp === 'skip' ? ', skipping missed times' : '';
  const named = schedule.zone === 'owner' ? zone : `always ${schedule.zone}`;

  return `${words} (${named})${missed}`;
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function formatDate(date: LocalDate): string {
  const weekday = SHORT_WEEKDAYS[getWeekday(date)] ?? '';

  return `${weekday} ${String(date.day)} ${(MONTHS[date.month - 1] ?? '').slice(0, 3)}`;
}

const FREQUENCY_UNITS = {
  minutely: 'minute',
  hourly: 'hour',
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
  yearly: 'year',
} as const;

function formatCadence(given: Repeat): string {
  const repeat = withImpliedDate(given);
  const interval = repeat.interval ?? 1;
  const unit = FREQUENCY_UNITS[repeat.frequency];

  const dayNames = new Set(repeat.byDay?.map((entry) => formatDay(entry)));

  const isWeekdays = isWeekdaySet(dayNames);
  const days = isWeekdays ? ['weekdays'] : [...dayNames];
  const every = interval === 1 ? `every ${unit}` : `every ${String(interval)} ${unit}s`;
  const hasDates = (repeat.byMonthDay ?? []).length > 0 || (repeat.byMonth ?? []).length > 0;

  if (isWeekdays && !hasDates && (repeat.frequency === 'daily' || repeat.frequency === 'weekly')) {
    return interval === 1 ? 'every weekday' : `${every}, on weekdays`;
  }

  if (repeat.frequency === 'weekly' && interval === 1 && !hasDates && days.length > 0) {
    return `every ${joinWords(days)}`;
  }

  return [every, formatDays(repeat, days), formatMonths(repeat)]
    .filter((part) => part !== '')
    .join(', ');
}

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

// A repeat that names no day comes on the day its start date falls on, so the words name that day.
function withImpliedDate(repeat: Repeat): Repeat {
  const hasDay = (repeat.byDay ?? []).length > 0;
  const hasMonthDay = (repeat.byMonthDay ?? []).length > 0;

  if (repeat.starts === undefined || hasDay || hasMonthDay) {
    return repeat;
  }

  const date = toLocalDate(repeat.starts);

  if (repeat.frequency === 'weekly') {
    return { ...repeat, byDay: [WEEKDAY_KEYS[getWeekday(date)] ?? 'mon'] };
  }

  if (repeat.frequency === 'monthly') {
    return { ...repeat, byMonthDay: [date.day] };
  }

  return repeat.frequency === 'yearly'
    ? { ...repeat, byMonth: repeat.byMonth ?? [date.month], byMonthDay: [date.day] }
    : repeat;
}

function toLocalDate(text: string): LocalDate {
  const [year = 0, month = 1, day = 1] = text.split('-').map(Number);

  return { year, month, day };
}

const LONG_WEEKDAYS = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
} as const;

function formatDay(entry: ByDay): string {
  if (typeof entry === 'string') {
    return LONG_WEEKDAYS[entry];
  }

  const day = LONG_WEEKDAYS[entry.day];

  return entry.nth === undefined ? day : `the ${formatOrdinal(entry.nth)} ${day}`;
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'] as const;

function formatOrdinal(nth: number): string {
  if (nth === -1) {
    return 'last';
  }

  return nth < 0 ? `${ORDINALS[-nth - 1] ?? ''} to last` : (ORDINALS[nth - 1] ?? '');
}

function isWeekdaySet(days: ReadonlySet<string>): boolean {
  return days.size === 5 && WEEKDAY_KEYS.slice(1, 6).every((day) => days.has(LONG_WEEKDAYS[day]));
}

function joinWords(words: readonly string[]): string {
  const last = words.at(-1) ?? '';

  return words.length < 2 ? last : `${words.slice(0, -1).join(', ')} and ${last}`;
}

function formatDays(repeat: Repeat, days: readonly string[]): string {
  const monthDays = [...new Set(repeat.byMonthDay)];

  if (monthDays.length === 0) {
    return days.length === 0 ? '' : `on ${joinWords(days)}`;
  }

  const dates = monthDays.map((day) => {
    const date = formatMonthDay(day);

    if (repeat.frequency !== 'monthly' || day <= 28) {
      return date;
    }

    return monthDays.length === 1
      ? `${date} (skipping shorter months)`
      : `${date} (when it exists)`;
  });

  const weekdays = days.length === 0 ? '' : ` but only on ${joinWords(days)}`;

  return `on ${joinWords(dates)}${weekdays}`;
}

function formatMonthDay(day: number): string {
  if (day === -1) {
    return 'the last day';
  }

  return day < 0 ? `day ${String(-day)} from the end` : `day ${String(day)}`;
}

function formatMonths(repeat: Repeat): string {
  const months = [...new Set(repeat.byMonth)].map((month) => MONTHS[month - 1] ?? '');

  return months.length === 0 ? '' : `in ${joinWords(months)}`;
}

function formatTimes(repeat: Repeat): string {
  const isElapsed = repeat.frequency === 'minutely' || repeat.frequency === 'hourly';

  return isElapsed ? '' : `at ${joinWords([...new Set(repeat.at ?? ['00:00'])])}`;
}

const EPOCH_DATE = '1970-01-01';

// Minutes and hours count from the epoch when nobody names a start.
function formatStart(repeat: Repeat): string {
  const isElapsed = repeat.frequency === 'minutely' || repeat.frequency === 'hourly';

  if (repeat.starts === undefined) {
    return '';
  }

  if (isElapsed && repeat.starts === EPOCH_DATE) {
    return '';
  }

  const date = toLocalDate(repeat.starts);

  return `from ${formatDate(date)} ${String(date.year)}`;
}

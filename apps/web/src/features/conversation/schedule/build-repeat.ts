import { FREQUENCIES, WEEKDAYS } from './constants.ts';
import { shouldTakeStartDate } from './should-take-start-date.ts';
import { toRepeatDraft } from './to-repeat-draft.ts';
import type { RepeatDraft, RepeatIssue, RepeatSchedule } from './types.ts';

type Repeat = RepeatSchedule['repeat'];

const LIMITED: ReadonlySet<string> = new Set(['minutely', 'hourly', 'daily']);

const CLOCK_TIME = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u;

// The saved repeat with the draft's changes, or what is wrong with the draft. A new frequency keeps
// each saved limit that it can take, and drops what only the old one takes. Every other field that
// the form leaves out stays.
export function buildRepeat(
  saved: RepeatSchedule,
  draft: RepeatDraft,
): { readonly schedule: RepeatSchedule } | RepeatIssue {
  const repeat = saved.repeat;
  const isSame = draft.frequency === repeat.frequency;
  const isElapsed = draft.frequency === 'minutely' || draft.frequency === 'hourly';
  const isWeekly = draft.frequency === 'weekly';
  const interval = Number(draft.interval);
  const days = draft.days.split(',');
  const at = draft.times.split(',').map((time) => time.trim());
  const needsStart = shouldTakeStartDate(saved, draft);

  if (!Number.isInteger(interval) || interval < 1 || interval > 1000) {
    return { field: 'interval', message: 'Enter a whole number from 1 to 1000.' };
  }

  if (isWeekly && draft.days === '') {
    return { field: 'days', message: 'Choose at least one day.' };
  }

  if (!isElapsed && !at.every((time) => CLOCK_TIME.test(time))) {
    return { field: 'times', message: 'Enter each time as HH:MM, separated by commas.' };
  }

  if (needsStart && draft.starts === '') {
    return { field: 'starts', message: 'Choose a start date.' };
  }

  // These name days only to limit when they open. In the other frequencies, the days are the repeat
  // itself, which the form asks for again.
  const keepsDays = LIMITED.has(repeat.frequency) && LIMITED.has(draft.frequency);

  const kept: Repeat = isSame
    ? repeat
    : {
        frequency:
          FREQUENCIES.find((frequency) => frequency.value === draft.frequency)?.value ??
          repeat.frequency,
        ...(keepsDays && repeat.byDay !== undefined ? { byDay: repeat.byDay } : {}),
        ...(keepsDays && repeat.byMonthDay !== undefined ? { byMonthDay: repeat.byMonthDay } : {}),

        // each month named would open a yearly repeat once more a year
        ...(repeat.byMonth === undefined || draft.frequency === 'yearly'
          ? {}
          : { byMonth: repeat.byMonth }),
        ...(repeat.starts === undefined ? {} : { starts: repeat.starts }),
      };

  const shown = toRepeatDraft(saved);

  // With no days of its own, a weekly repeat would leave the ticked day to follow a new start date.
  const hasNewDays =
    isWeekly &&
    (!isSame ||
      draft.days !== shown.days ||
      (repeat.byDay === undefined && draft.starts !== shown.starts));

  return {
    schedule: {
      ...saved,
      repeat: {
        ...kept,
        ...(interval === (kept.interval ?? 1) ? {} : { interval }),
        ...(hasNewDays
          ? { byDay: WEEKDAYS.map((day) => day.value).filter((day) => days.includes(day)) }
          : {}),
        ...(isElapsed ? {} : { at }),
        ...(needsStart ? { starts: draft.starts } : {}),
      },
    },
  };
}

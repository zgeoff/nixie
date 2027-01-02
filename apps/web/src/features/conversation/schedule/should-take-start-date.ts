import type { RepeatDraft, RepeatSchedule } from './types.ts';

// Whether the repeat counts from a start date, or takes its day from one.
export function shouldTakeStartDate(saved: RepeatSchedule, draft: RepeatDraft): boolean {
  const repeat = saved.repeat;

  const hasDay =
    draft.frequency === repeat.frequency &&
    (repeat.byDay !== undefined || repeat.byMonthDay !== undefined);

  return (
    Number(draft.interval) > 1 ||
    ((draft.frequency === 'monthly' || draft.frequency === 'yearly') && !hasDay)
  );
}

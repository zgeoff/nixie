import { isRecord } from '@zgeoff/std';

export type ScheduleInput =
  | { readonly at: string }
  | {
      readonly schedule: {
        readonly repeat: Readonly<Record<string, unknown>>;
        readonly hours?: Readonly<Record<string, unknown>>;
        readonly idleMinutes?: number;
        readonly zone: string;
        readonly catchUp: string;
      };
    };

export type SchedulePick =
  | { readonly kind: 'input'; readonly input: ScheduleInput }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// A v1 trigger in the repeat shape, when the repeat fires at the same times. A repeat counts minutes
// from 1970's local midnight and v1 from the epoch, so the zone's offset must be whole steps.
export function pickScheduleInput(trigger: unknown, epochOffsetMinutes: number): SchedulePick {
  if (!isRecord(trigger)) {
    return { kind: 'unrepresentable', reason: 'its trigger is not an object' };
  }

  const at = trigger['at'];

  if (typeof at === 'string') {
    return { kind: 'input', input: { at } };
  }

  const schedule = trigger['schedule'];

  if (!isRecord(schedule) || typeof schedule['zone'] !== 'string') {
    return { kind: 'unrepresentable', reason: 'its schedule has no zone' };
  }

  const base = {
    zone: schedule['zone'],
    catchUp: typeof schedule['catchUp'] === 'string' ? schedule['catchUp'] : 'once',
  };

  const window = schedule['window'];
  const idleMinutes = schedule['idleMinutes'];

  if (window !== undefined) {
    return pickQuietWindow(schedule, { window, idleMinutes, base });
  }

  if (idleMinutes !== undefined) {
    return {
      kind: 'unrepresentable',
      reason: 'it waits for a quiet conversation outside any window, which v2 schedules cannot say',
    };
  }

  // v1's newer schedules are already in the repeat shape, with optional hours.
  if (isRecord(schedule['repeat'])) {
    const hours = isRecord(schedule['hours']) ? { hours: schedule['hours'] } : {};

    return {
      kind: 'input',
      input: { schedule: { repeat: schedule['repeat'], ...hours, ...base } },
    };
  }

  const repeat = pickRepeat(schedule, epochOffsetMinutes);

  return repeat.kind === 'repeat'
    ? { kind: 'input', input: { schedule: { repeat: repeat.repeat, ...base } } }
    : repeat;
}

interface WindowFields {
  readonly window: unknown;
  readonly idleMinutes: unknown;
  readonly base: { readonly zone: string; readonly catchUp: string };
}

// A v1 window that waits for a quiet conversation fires once a day or week from the window's start,
// waits within the window, and is skipped once the window ends, as a v2 schedule with hours and
// idleMinutes does. A window with no wait let a late fire through until its end, which v2 can't say.
function pickQuietWindow(
  schedule: Readonly<Record<string, unknown>>,
  fields: WindowFields,
): SchedulePick {
  const window = fields.window;
  const idleMinutes = fields.idleMinutes;

  if (typeof idleMinutes !== 'number') {
    return {
      kind: 'unrepresentable',
      reason: 'it fires once in a window of the day, which v2 schedules cannot say',
    };
  }

  if (!isRecord(window) || typeof window['from'] !== 'string') {
    return { kind: 'unrepresentable', reason: 'its window has no start' };
  }

  const every = schedule['every'];

  if (every !== 'day' && every !== 'week') {
    return { kind: 'unrepresentable', reason: 'its window repeats in a way v2 cannot read' };
  }

  const times = { at: [window['from']] };

  const repeat =
    every === 'week'
      ? { frequency: 'weekly', byDay: [schedule['on']], ...times }
      : { frequency: 'daily', ...times };

  return {
    kind: 'input',
    input: { schedule: { repeat, hours: window, idleMinutes, ...fields.base } },
  };
}

type RepeatPick =
  | { readonly kind: 'repeat'; readonly repeat: Readonly<Record<string, unknown>> }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

function pickRepeat(
  schedule: Readonly<Record<string, unknown>>,
  epochOffsetMinutes: number,
): RepeatPick {
  const every = schedule['every'];
  const at = schedule['at'];
  const times = typeof at === 'string' ? { at: [at] } : {};

  if (every === 'day') {
    return { kind: 'repeat', repeat: { frequency: 'daily', ...times } };
  }

  if (every === 'week') {
    return { kind: 'repeat', repeat: { frequency: 'weekly', byDay: [schedule['on']], ...times } };
  }

  if (every === 'hour') {
    return { kind: 'repeat', repeat: { frequency: 'hourly' } };
  }

  const minutes = isRecord(every) ? every['minutes'] : undefined;

  if (typeof minutes !== 'number') {
    return { kind: 'unrepresentable', reason: 'its schedule repeats in a way v2 cannot read' };
  }

  if (epochOffsetMinutes % minutes !== 0) {
    return {
      kind: 'unrepresentable',
      reason: `it fires every ${String(minutes)} minutes counted from 1970 in UTC, and v2 counts them from midnight in its zone, so its times would move`,
    };
  }

  return { kind: 'repeat', repeat: { frequency: 'minutely', interval: minutes } };
}

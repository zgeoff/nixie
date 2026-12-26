import { isRecord } from '@zgeoff/std';

// What a task waits for: a trigger by its full name, and what to ask of it.
export type TaskWait =
  | { readonly on: 'time.at'; readonly match: { readonly at: number } }
  | {
      readonly on: 'time.repeats';
      readonly match: {
        readonly schedule: {
          readonly repeat: Readonly<Record<string, unknown>>;
          readonly hours?: Readonly<Record<string, unknown>>;
          readonly zone: string;
          readonly catchUp: string;
        };
      };
    }
  | {
      readonly on: 'conversation.quiet';
      readonly match: {
        readonly from: string;
        readonly to: string;
        readonly quietMinutes: number;
        readonly byDay?: readonly unknown[];
      };
    };

export interface ZoneFacts {
  // The user's zone, which every quiet wait reads its hours in.
  readonly userZone: string;

  // The trigger's zone's offset at the start of 1970.
  readonly epochOffsetMinutes: number;
}

export type WaitPick =
  | { readonly kind: 'input'; readonly input: TaskWait }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// What a v1 trigger becomes, when the task then starts at the same times. A repeat counts minutes
// from 1970's local midnight and v1 from the epoch, so the zone's offset must be whole steps.
export function pickWaitInput(trigger: unknown, facts: ZoneFacts): WaitPick {
  if (!isRecord(trigger)) {
    return { kind: 'unrepresentable', reason: 'its trigger is not an object' };
  }

  const at = trigger['at'];

  if (typeof at === 'string') {
    return { kind: 'input', input: { on: 'time.at', match: { at: Date.parse(at) } } };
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
    return pickQuietWindow(schedule, { window, idleMinutes, zone: base.zone, facts });
  }

  if (idleMinutes !== undefined) {
    return {
      kind: 'unrepresentable',
      reason: 'it waits for a quiet conversation outside any window, which v2 cannot say',
    };
  }

  // v1's newer schedules are already in the repeat shape, with optional hours.
  if (isRecord(schedule['repeat'])) {
    const hours = isRecord(schedule['hours']) ? { hours: schedule['hours'] } : {};

    return {
      kind: 'input',
      input: {
        on: 'time.repeats',
        match: { schedule: { repeat: schedule['repeat'], ...hours, ...base } },
      },
    };
  }

  const repeat = pickRepeat(schedule, facts.epochOffsetMinutes);

  return repeat.kind === 'repeat'
    ? {
        kind: 'input',
        input: { on: 'time.repeats', match: { schedule: { repeat: repeat.repeat, ...base } } },
      }
    : repeat;
}

interface WindowFields {
  readonly window: unknown;
  readonly idleMinutes: unknown;
  readonly zone: string;
  readonly facts: ZoneFacts;
}

// A v1 window that waits for a quiet conversation fires at most once each day or week, inside the
// window, as a wait for a quiet conversation does. A window with no quiet time let a late fire
// through until its end, which v2 can't say.
function pickQuietWindow(
  schedule: Readonly<Record<string, unknown>>,
  fields: WindowFields,
): WaitPick {
  const window = fields.window;
  const idleMinutes = fields.idleMinutes;

  if (typeof idleMinutes !== 'number') {
    return {
      kind: 'unrepresentable',
      reason: 'it fires once in a window of the day, which v2 cannot say',
    };
  }

  if (
    !isRecord(window) ||
    typeof window['from'] !== 'string' ||
    typeof window['until'] !== 'string'
  ) {
    return { kind: 'unrepresentable', reason: 'its window has no start or no end' };
  }

  const every = schedule['every'];

  if (every !== 'day' && every !== 'week') {
    return { kind: 'unrepresentable', reason: 'its window repeats in a way v2 cannot read' };
  }

  if (fields.zone !== 'owner' && fields.zone !== fields.facts.userZone) {
    return {
      kind: 'unrepresentable',
      reason: `it waits for a quiet conversation in the zone ${fields.zone}, and v2 reads those hours in yours, which is ${fields.facts.userZone}; create the task again with the hours in your own zone`,
    };
  }

  return {
    kind: 'input',
    input: {
      on: 'conversation.quiet',
      match: {
        from: window['from'],
        to: window['until'],
        quietMinutes: idleMinutes,
        ...(every === 'week' ? { byDay: [schedule['on']] } : {}),
      },
    },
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

  return {
    kind: 'repeat',
    repeat: { frequency: 'minutely', interval: minutes, starts: '1970-01-01' },
  };
}

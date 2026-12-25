import type { WiredRead } from '@heynixie/kernel';
import { pickNextFire } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import type { RetireDate } from '../inputs/find-retire-issue.ts';
import type { NotebookOptions } from '../types.ts';

const DAY_MS = 86_400_000;

// When to retire a note: undefined when the input says nothing, and null when it clears the date.
export async function readRetireDate(
  wired: WiredRead,
  options: Pick<NotebookOptions, 'readZone'>,
  input: RetireDate,
): Promise<number | null | undefined> {
  if (input.retireOn === undefined) {
    return input.retireAt;
  }

  const zone = await options.readZone(wired);

  return pickDayStart(input.retireOn, zone);
}

// The first moment of a date in a zone, which is not midnight where the clock skips it.
export function pickDayStart(date: string, zone: string): number {
  const fire = pickNextFire(
    'retire',
    {
      schedule: {
        repeat: { frequency: 'daily', starts: date, at: ['00:00'] },
        zone,
        catchUp: 'once',
      },
    },
    Date.parse(`${date}T00:00:00Z`) - 2 * DAY_MS,
    zone,
  );

  invariant(fire !== null, 'a daily schedule always has a next time');

  return fire.scheduledFor;
}

import { defineFeature } from '@heynixie/kernel';
import type { Scope, WriteTx } from '@heynixie/kernel';
import { timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import { z } from 'zod';
import { threads } from '../threads.ts';
import type { Wait } from '../types.ts';

interface ClockScope extends Scope {
  readonly name: 'clock';
  readonly tables: object;
  readonly subjects: 'clock.timer';
}

export interface ClockOptions {
  // Runs inside the timers' commit once the time has fired, so a test can cut the commit there.
  readonly beforeCommit?: () => void;
}

const MATCH = z.object({
  at: z
    .string()
    .regex(/^\d\d:\d\d$/u)
    .describe('The time of day, as HH:MM in UTC.'),
});

const rang = threads.messages.type({ value: z.object({ atMs: z.int() }) });

const OFFERS = {
  daily: {
    description: 'A time of day comes round.',
    match: MATCH,
    whileRunning: 'skip',
    message: rang,
  },
} as const;

// A source of times: one daily timer for each wait, under the wait's ID.
export function buildClock(options: ClockOptions = {}) {
  const kit = defineFeature<object>()({
    name: 'clock',
    subjects: { timer: { shortIDPrefix: 'clk', forget: 'plain' } },
    migrations: [],
    uses: {
      threads: threads.messages.use({ rang }),
      due: timers.use<ClockScope>({ onDue: (tx, due) => writeDue(tx, due) }),
      triggers: threads.triggers.offer<ClockScope, typeof OFFERS>({
        offers: OFFERS,
        onWaitSet: async (tx, wait) => {
          await kit.uses.due.repeat(tx.wired, {
            key: wait.waitID,
            schedule: toSchedule(wait),
            payload: {},
          });
        },
        onWaitStopped: async (tx, wait) => {
          await kit.uses.due.cancel(tx.wired, wait.waitID);

          // Kept so a test reads which time the clock stopped.
          await tx.append({
            kind: 'clock.cancelled',
            subject: { type: 'clock.timer', id: wait.waitID },
            copies: [],
            payload: { at: wait.match === undefined ? 'forgotten' : MATCH.parse(wait.match).at },
          });
        },
      }),
    },
  });

  const writeDue = async (tx: WriteTx<ClockScope>, due: DueTime): Promise<void> => {
    await kit.uses.triggers.fire(tx.wired, 'daily', {
      atMs: due.dueAtMs,
      isMatch: (_match, waitID) => waitID === due.key,
      message: {
        key: `${due.key}/${String(due.dueAtMs)}`,
        value: { atMs: due.dueAtMs },
        copies: [],
      },
    });

    options.beforeCommit?.();
  };

  return kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'cancelled',
        version: 1,
        kinds: ['clock.cancelled'],
        reset: async () => {},
        apply: async () => {},
        forget: async () => {},
      }),
    ],
  });
}

function toSchedule(wait: Wait) {
  return {
    repeat: { frequency: 'daily', at: [MATCH.parse(wait.match).at] },
    zone: 'UTC',
    catchUp: 'once',
  } as const;
}

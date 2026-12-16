import type { Feature } from '@heynixie/core';
import { topicPattern } from './constants.ts';
import { runDueTimers } from './delivery/run-due-timers.ts';
import { schedulingSchema } from './scheduling-schema.ts';
import { timerProjection } from './timers/timer-projection.ts';
import type { DueHandler } from './types.ts';

export interface SchedulingOptions {
  // One handler per topic. A timer whose topic has no handler stays pending and is never tried.
  readonly handlers: Readonly<Record<string, DueHandler>>;
  readonly everyMs?: number;
}

export function scheduling(options: SchedulingOptions): Feature {
  const handlers = { ...options.handlers };

  for (const topic of Object.keys(handlers)) {
    if (!topicPattern.test(topic)) {
      throw new RangeError(
        `name each topic as lowercase words of letters and digits joined by hyphens, starting with a letter: ${JSON.stringify(topic)}`,
      );
    }
  }

  return {
    name: 'scheduling',
    schema: schedulingSchema,
    projections: [timerProjection],
    workers: [
      {
        name: 'due-timers',
        everyMs: options.everyMs ?? 1000,
        run: (ctx) =>
          Promise.try(() => {
            runDueTimers(ctx, handlers);
          }),
      },
    ],
  };
}

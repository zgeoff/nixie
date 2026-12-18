import { defineFeature } from '@heynixie/kernel';
import { topicPattern } from './constants.ts';
import { runCheckedHandler } from './delivery/run-checked-handler.ts';
import { runDueTimers } from './delivery/run-due-timers.ts';
import { SCHEDULING_MIGRATIONS } from './schema/scheduling-migrations.ts';
import { timerProjection } from './timers/timer-projection.ts';
import { writeTimerCancel } from './timers/write-timer-cancel.ts';
import { writeTimerSet } from './timers/write-timer-set.ts';
import type { DueHandler, SchedulingTables, Timers } from './types.ts';

export interface SchedulingOptions {
  // One handler per topic. A timer whose topic has no handler stays pending and is never tried.
  readonly handlers: Readonly<Record<string, DueHandler>>;

  // How often to look for due timers when no commit and no due time woke the worker first.
  readonly everyMs?: number;
}

const DEFAULT_EVERY_MS = 60_000;
const BACK_OFF_MS = 1000;

// Each call builds its own kit, so every host installs a fresh scheduling feature.
export function scheduling(options: SchedulingOptions) {
  const handlers = { ...options.handlers };
  const everyMs = options.everyMs ?? DEFAULT_EVERY_MS;

  for (const topic of Object.keys(handlers)) {
    if (!topicPattern.test(topic)) {
      throw new RangeError(
        `name each topic as lowercase words of letters and digits joined by hyphens, starting with a letter: ${JSON.stringify(topic)}`,
      );
    }
  }

  const kit = defineFeature<SchedulingTables>()({
    name: 'scheduling',
    subjects: { timer: { shortIDPrefix: 'w' } },
    migrations: SCHEDULING_MIGRATIONS,
  });

  const timers: Timers = { at: kit.port(writeTimerSet), cancel: kit.port(writeTimerCancel) };
  const deliver = kit.port(runCheckedHandler);

  const feature = kit.feature({
    operations: {},
    projections: [kit.projection(timerProjection)],
    workers: [
      kit.worker({
        name: 'due-timers',
        everyMs,
        backOffMs: Math.min(everyMs, BACK_OFF_MS),
        wakesOnCommit: true,
        wakesOthersAtEnd: true,
        pass: (context) => runDueTimers(context, handlers, deliver),
      }),
    ],
  });

  return { feature, timers };
}

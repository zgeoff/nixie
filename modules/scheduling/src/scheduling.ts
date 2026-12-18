import { defineFeature } from '@heynixie/kernel';
import { topicPattern } from './constants.ts';
import { runCheckedHandler } from './delivery/run-checked-handler.ts';
import { runDueTimers } from './delivery/run-due-timers.ts';
import { readRepeatNext } from './repeats/read-repeat-next.ts';
import { repeatProjection } from './repeats/repeat-projection.ts';
import { runZoneChange } from './repeats/run-zone-change.ts';
import { writeCancel } from './repeats/write-cancel.ts';
import type { ReadZone } from './repeats/write-repeat-armed.ts';
import { writeRepeatPostponed } from './repeats/write-repeat-postponed.ts';
import { writeRepeatSet } from './repeats/write-repeat-set.ts';
import { writeRepeatSkipped } from './repeats/write-repeat-skipped.ts';
import { SCHEDULING_MIGRATIONS } from './schema/scheduling-migrations.ts';
import { timerProjection } from './timers/timer-projection.ts';
import { writeTimerSet } from './timers/write-timer-set.ts';
import type { DueHandler, SchedulingTables, Timers } from './types.ts';

export interface SchedulingOptions {
  // One handler per topic. A timer whose topic has no handler stays pending and is never tried.
  readonly handlers: Readonly<Record<string, DueHandler>>;

  // The user's zone now, such as where their newest message came from. A repeat in the user's zone
  // moves with it.
  readonly readZone?: ReadZone;

  // How often to look for due timers when no commit and no due time woke the worker first.
  readonly everyMs?: number;
}

const DEFAULT_EVERY_MS = 60_000;
const BACK_OFF_MS = 1000;

// Each call builds its own kit, so every host installs a fresh scheduling feature.
export function scheduling(options: SchedulingOptions) {
  const handlers = { ...options.handlers };

  for (const topic of Object.keys(handlers)) {
    if (!topicPattern.test(topic)) {
      throw new RangeError(
        `name each topic as lowercase words of letters and digits joined by hyphens, starting with a letter: ${JSON.stringify(topic)}`,
      );
    }
  }

  return createSchedulingParts(handlers, options);
}

// handlers may fill up after this, and before the worker runs.
export function createSchedulingParts(
  handlers: Readonly<Record<string, DueHandler>>,
  options: Omit<SchedulingOptions, 'handlers'>,
) {
  const everyMs = options.everyMs ?? DEFAULT_EVERY_MS;
  const readZone = options.readZone ?? (() => Promise.resolve('UTC'));

  const kit = defineFeature<SchedulingTables>()({
    name: 'scheduling',
    subjects: { timer: { shortIDPrefix: 'w' }, repeat: { shortIDPrefix: 'b' } },
    migrations: SCHEDULING_MIGRATIONS,
  });

  const timers: Timers = {
    at: kit.port(writeTimerSet),
    cancel: kit.port(writeCancel),
    repeat: kit.port((tx, draft) => writeRepeatSet(tx, readZone, draft)),
    skip: kit.port((tx, key) => writeRepeatSkipped(tx, readZone, key)),
    postpone: kit.port((tx, key, untilMs) => writeRepeatPostponed(tx, readZone, { key, untilMs })),
    readNext: kit.readPort((tx, key, count) => readRepeatNext(tx, readZone, { key, count })),
  };

  const deliver = kit.port(runCheckedHandler);

  const feature = kit.feature({
    operations: {},
    projections: [kit.projection(timerProjection), kit.projection(repeatProjection)],
    workers: [
      kit.worker({
        name: 'due-timers',
        everyMs,
        backOffMs: Math.min(everyMs, BACK_OFF_MS),
        wakesOnCommit: true,
        batchesWakes: true,
        work: async (context) => {
          await runZoneChange(context, readZone);

          return runDueTimers(context, handlers, deliver, readZone);
        },
      }),
    ],
  });

  return { feature, timers };
}

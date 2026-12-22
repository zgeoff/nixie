import { defineFeature } from '@heynixie/kernel';
import { runCheckedHandler } from './delivery/run-checked-handler.ts';
import { runDueTimers } from './delivery/run-due-timers.ts';
import { readPostponeRefusal } from './repeats/read-postpone-refusal.ts';
import { readRepeatNext } from './repeats/read-repeat-next.ts';
import { repeatProjection } from './repeats/repeat-projection.ts';
import { runZoneChange } from './repeats/run-zone-change.ts';
import { writeCancel } from './repeats/write-cancel.ts';
import type { ReadZone } from './repeats/write-repeat-armed.ts';
import { writeRepeatPostponed } from './repeats/write-repeat-postponed.ts';
import { writeRepeatSet } from './repeats/write-repeat-set.ts';
import { writeRepeatSkipped } from './repeats/write-repeat-skipped.ts';
import { TIMERS_MIGRATIONS } from './schema/timers-migrations.ts';
import { timerProjection } from './timers/timer-projection.ts';
import { writeTimerSet } from './timers/write-timer-set.ts';
import type { DueHandler, Timers, TimersTables } from './types.ts';

export interface TimerPartsOptions {
  // One handler per topic. A timer whose topic has no handler stays pending and is never tried.
  readonly handlers: Readonly<Record<string, DueHandler>>;

  // The user's zone now. A repeat in the user's zone moves with it.
  readonly readZone?: ReadZone;

  // How often to look for due timers when no commit and no due time woke the worker first.
  readonly everyMs?: number;
}

const DEFAULT_EVERY_MS = 60_000;
const BACK_OFF_MS = 1000;

// What the timers service keeps and runs. Each call builds its own kit, so every host installs a
// fresh one. handlers may fill up after this, and before the worker runs.
export function createTimerParts(options: TimerPartsOptions) {
  const handlers = options.handlers;
  const everyMs = options.everyMs ?? DEFAULT_EVERY_MS;
  const readZone = options.readZone ?? (() => Promise.resolve('UTC'));

  const kit = defineFeature<TimersTables>()({
    name: 'timers',
    subjects: { timer: { shortIDPrefix: 'tmr' }, repeat: { shortIDPrefix: 'rpt' } },
    migrations: TIMERS_MIGRATIONS,
  });

  const timers: Timers = {
    at: kit.port(writeTimerSet),
    cancel: kit.port(writeCancel),
    repeat: kit.port((tx, draft) => writeRepeatSet(tx, readZone, draft)),
    skip: kit.port((tx, key) => writeRepeatSkipped(tx, readZone, key)),
    postpone: kit.port((tx, key, untilMs) => writeRepeatPostponed(tx, readZone, { key, untilMs })),
    checkPostpone: kit.readPort((tx, key, untilMs) =>
      readPostponeRefusal(tx, readZone, { key, untilMs }),
    ),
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
        wakesOn: { kinds: [...timerProjection.kinds, ...repeatProjection.kinds] },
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

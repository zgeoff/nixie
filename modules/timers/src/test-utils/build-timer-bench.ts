import { timerSubjectType } from '../constants.ts';
import type { TimersOptions } from '../service/create-timers-service.ts';
import { timers } from '../service/timers.ts';
import { readTimers } from './read-timers.ts';
import type { TimerReadHost } from './read-timers.ts';

// What a test needs of the test host it started with the service.
interface TimerHost extends TimerReadHost {
  readonly runWorker: (name: string) => Promise<unknown>;
}

// The real timers service for a feature's tests, with what it keeps in reach. A test moves the
// clock and then calls run, as the worker would at that time.
export function buildTimerBench(host: () => TimerHost, options: TimersOptions = {}) {
  const service = timers.create(options);

  return {
    service,
    subjectType: timerSubjectType,
    run: () => host().runWorker(`${service.key}.due-timers`),
    readTimers: () => readTimers(host()),
  };
}

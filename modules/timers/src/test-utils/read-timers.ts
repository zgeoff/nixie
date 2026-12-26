import { buildTimerBench } from './build-timer-bench.ts';
import type { TimerHost, TimerLine } from './build-timer-bench.ts';

// Every timer of a test host that runs the timers service, soonest due first, for a test that did
// not build the service itself.
export function readTimers(host: TimerHost): Promise<TimerLine[]> {
  return buildTimerBench(() => host).readTimers();
}

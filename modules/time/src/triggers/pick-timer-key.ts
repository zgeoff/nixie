import { formatSchedule } from '@heynixie/timers';
import type { Schedule } from '@heynixie/timers';

// The key of a repeat's timer, from the wait and a digest of its schedule, so the same schedule set
// again finds its skip and its next time. The start date stays out: a schedule that left it out is
// the same whatever date was filled in.
export function pickTimerKey(
  waitID: string,
  schedule: Schedule,
  digest: (text: string) => string,
): string {
  const { starts: _starts, ...repeat } = schedule.repeat;

  return `${waitID}/${digest(formatSchedule({ ...schedule, repeat }))}`;
}

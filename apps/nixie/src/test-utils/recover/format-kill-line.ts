import type { FaultPoint } from './parse-fault-point.ts';

// What the test build prints just before it kills itself, so a test can tell that kill from any
// other SIGKILL, such as one for lack of memory.
export function formatKillLine(point: Pick<FaultPoint, 'name'>): string {
  return `killed at ${point.name}`;
}

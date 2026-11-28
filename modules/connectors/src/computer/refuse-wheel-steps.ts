import type { DirectResult } from '@heynixie/tools/definition';
import { refuseComputer } from './run-computer-call';

const maxWheelSteps = 50;

export function refuseWheelSteps(by: number): DirectResult | null {
  return Number.isInteger(by) && Math.abs(by) >= 1 && Math.abs(by) <= maxWheelSteps
    ? null
    : refuseComputer(
        'BAD_STEPS',
        `by is a whole number of wheel steps, 1 to ${String(maxWheelSteps)} in either direction`,
      );
}

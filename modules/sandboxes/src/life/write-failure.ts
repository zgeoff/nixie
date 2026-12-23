import type { SandboxFailure } from '../types.ts';
import type { SandboxLife } from './types.ts';

// The work goes on past a failure, such as the retry of a destroy that holds a slot, so a reporter
// that throws must not stop it.
export function writeFailure(life: Pick<SandboxLife, 'onFailure'>, failure: SandboxFailure): void {
  try {
    life.onFailure(failure);
  } catch {
    // The report is lost, and the work goes on.
  }
}

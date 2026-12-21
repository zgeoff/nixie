import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { SandboxFailure } from '../types.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

// Destroys the sandbox, then drops its note. One that will not go is reported, and its note and its
// place among the live ones stay as they were.
export async function removeOnce(life: SandboxLife, id: string): Promise<boolean> {
  try {
    await waitWithin(life.runtime.destroy(id), { clock: life.clock, limitMs: RUNTIME_WAIT_MS });

    await life.notes.gone(id);

    return true;
  } catch (error) {
    writeFailure(life, { sandboxID: id, doing: 'destroy', error });

    return false;
  }
}

// The caller retries a destroy that failed, and holds the slot meanwhile, so a reporter that throws
// must not stop the retry, or the slot is never freed.
function writeFailure(life: SandboxLife, failure: SandboxFailure): void {
  try {
    life.onFailure(failure);
  } catch {
    // The report is lost, and the retry goes on.
  }
}

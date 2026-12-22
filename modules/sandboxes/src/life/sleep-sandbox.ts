import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

// Puts the sandbox to sleep, then records it. A crash between the two leaves it noted awake, and
// the next start's clean-up puts it to sleep and records it then.
export async function sleepSandbox(life: SandboxLife, id: string): Promise<void> {
  await waitWithin(life.runtime.sleep(id), { clock: life.clock, limitMs: RUNTIME_WAIT_MS });

  await life.notes.slept(id);
}

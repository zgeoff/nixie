import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

// Puts the sandbox to sleep, then records it. A crash between the two leaves it noted awake, and
// the next start's clean-up puts it to sleep and records it then.
export async function sleepSandbox(life: SandboxLife, id: string): Promise<void> {
  await life.memory.readRise(id);

  const sleeping = life.runtime.sleep(id);

  try {
    await waitWithin(sleeping, { clock: life.clock, limitMs: RUNTIME_WAIT_MS });
  } catch (error) {
    life.lateSleeps.set(id, forgetSettled(life, id, sleeping));
    throw error;
  }

  life.memory.rest(id);

  await life.notes.slept(id);
}

async function forgetSettled(
  life: SandboxLife,
  id: string,
  sleeping: Promise<void>,
): Promise<void> {
  await Promise.allSettled([sleeping]);

  life.lateSleeps.delete(id);
}

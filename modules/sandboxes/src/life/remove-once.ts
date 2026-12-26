import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';
import { writeFailure } from './write-failure.ts';

// Destroys the sandbox, then drops its note. One that will not go is reported, and its note and its
// place among the live ones stay as they were.
export async function removeOnce(life: SandboxLife, id: string): Promise<boolean> {
  life.runtime.cutOff(id);

  try {
    await life.memory.readRise(id);

    await waitWithin(life.runtime.destroy(id), { clock: life.clock, limitMs: RUNTIME_WAIT_MS });

    life.memory.drop(id);

    await life.notes.gone(id);

    return true;
  } catch (error) {
    writeFailure(life, { sandboxID: id, doing: 'destroy', error });

    return false;
  }
}

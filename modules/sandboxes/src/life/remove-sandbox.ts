import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';

// Destroys the sandbox, then drops its note. One that will not go stays noted as leaving, and the
// clean-up tries again.
export async function removeSandbox(life: SandboxLife, id: string): Promise<boolean> {
  try {
    await waitWithin(life.runtime.destroy(id), { clock: life.clock, limitMs: RUNTIME_WAIT_MS });

    await life.notes.gone(id);

    return true;
  } catch (error) {
    life.onFailure({ sandboxID: id, doing: 'destroy', error });

    await Promise.allSettled([life.notes.leaving(id)]);

    return false;
  } finally {
    life.live.delete(id);
  }
}

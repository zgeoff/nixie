import type { SandboxLife } from '../types.ts';
import { runInTurn } from './run-in-turn.ts';
import { sleepBeside } from './sleep-beside.ts';
import type { KeyHold } from './types.ts';

interface UnheldSandbox {
  readonly id: string;
  readonly waking: Promise<unknown>;
}

// Waits for the wake and the sleep outside the key's turn, so neither holds up an open of another
// sandbox, or a caller who gives up.
export async function sleepUnheld(
  life: SandboxLife,
  hold: KeyHold,
  unheld: UnheldSandbox,
): Promise<void> {
  await Promise.allSettled([unheld.waking]);

  await runInTurn(hold, () => {
    if (hold.opened?.id !== unheld.id) {
      hold.sleeping = { id: unheld.id, done: sleepBeside(life, hold, unheld.id) };
    }

    return Promise.resolve();
  });
}

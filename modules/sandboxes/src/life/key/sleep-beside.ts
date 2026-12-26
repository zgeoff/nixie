import type { SandboxLife } from '../types.ts';
import { sleepClosed } from './sleep-closed.ts';
import type { KeyHold } from './types.ts';

// The sleep holds no turn, and the hold names it until it ends.
export async function sleepBeside(life: SandboxLife, hold: KeyHold, id: string): Promise<void> {
  await sleepClosed(life, id);

  hold.sleeping = null;
}

import type { SandboxLife } from './types.ts';

// Puts the sandbox to sleep, then records it. A crash between the two leaves it noted awake, and
// the next start's clean-up puts it to sleep and records it then.
export async function sleepSandbox(life: SandboxLife, id: string): Promise<void> {
  await life.runtime.sleep(id);
  await life.notes.slept(id);
}

import type { SandboxLife } from '../types.ts';

// Until this commits the old one stands, and after it the new one does.
export async function writeSwitch(
  life: SandboxLife,
  id: string,
  replaces: string | null,
): Promise<void> {
  const isReady = await life.notes.ready(id, replaces);

  if (!isReady) {
    throw new Error('the sandbox was given up while it was being made');
  }
}

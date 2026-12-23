import type { Guest } from '@heynixie/sandbox';
import { removeSandbox } from '../remove-sandbox.ts';
import type { SandboxLife } from '../types.ts';

// A create that failed may still have left a sandbox behind, which goes once the create settles.
export async function removeWhenMade(
  life: SandboxLife,
  id: string,
  creating: Promise<Guest>,
): Promise<void> {
  await Promise.allSettled([creating]);

  await removeSandbox(life, id);
}

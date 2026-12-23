import type { Guest } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../../constants.ts';
import { removeSandbox } from '../remove-sandbox.ts';
import type { SandboxLife } from '../types.ts';
import { waitWithin } from '../wait-within.ts';

// A create that failed may still have left a sandbox behind, which goes once the create settles. One
// that hangs is destroyed at its limit, and again if it settles after all.
export async function removeWhenMade(
  life: SandboxLife,
  id: string,
  creating: Promise<Guest>,
): Promise<void> {
  const settled = Promise.allSettled([creating]);

  const [ended] = await Promise.allSettled([
    waitWithin(settled, { clock: life.clock, limitMs: RUNTIME_WAIT_MS }),
  ]);

  await removeSandbox(life, id);

  if (ended.status === 'rejected') {
    const [made] = await settled;

    if (made.status === 'fulfilled') {
      await removeSandbox(life, id);
    }
  }
}

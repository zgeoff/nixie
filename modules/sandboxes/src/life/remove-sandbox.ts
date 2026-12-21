import { removeOnce } from './remove-once.ts';
import type { SandboxLife } from './types.ts';

// Destroys the sandbox, then drops its note. One that will not go stays noted as leaving, and the
// clean-up tries again.
export async function removeSandbox(life: SandboxLife, id: string): Promise<boolean> {
  try {
    const isGone = await removeOnce(life, id);

    if (!isGone) {
      await Promise.allSettled([life.notes.leaving(id)]);
    }

    return isGone;
  } finally {
    life.live.delete(id);
  }
}

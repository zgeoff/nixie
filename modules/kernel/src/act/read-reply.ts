import type { ActionResult } from '../types.ts';
import type { ActDeps } from './types.ts';

// The result as a caller hears it now: one still sending says what holds it. No record keeps that,
// because it can change at any moment, and a read that fails leaves the result as it is.
export async function readReply(deps: ActDeps, result: ActionResult): Promise<ActionResult> {
  if (result.kind !== 'sending') {
    return result;
  }

  const heldBy = await deps.context
    .read((ktx) => deps.parts().sends.readHeldBy(ktx, result.sendID))
    .catch(() => []);

  return heldBy.length === 0 ? result : { ...result, heldBy };
}

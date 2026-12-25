import { toTagged } from '@zgeoff/std';
import type { ActionID, ActionResult } from '../types.ts';
import type { ActDeps } from './types.ts';
import { readEarlier, writeStarted } from './write-new-action.ts';
import type { ClaimedStart, NewAction } from './write-new-action.ts';

// Records the start of an action under a key, with the ruling that allowed it, before its prepare
// reaches outside. A crash in the prepare then leaves proof that it began, and nothing runs it again.
export function writeClaim(
  deps: ActDeps,
  action: Omit<NewAction, 'before'>,
): Promise<ClaimedStart | { readonly kind: 'replayed'; readonly result: ActionResult }> {
  return deps.context.write(async (ktx) => {
    const earlier = await readEarlier(deps, ktx, action);

    if (earlier !== null) {
      return { kind: 'replayed', result: earlier };
    }

    const actionID = action.actionID ?? toTagged<ActionID>(ktx.newID());

    const started = await writeStarted(ktx, actionID, action, action.ruled);

    return { kind: 'claimed', actionID, startedSeq: started.seq };
  });
}

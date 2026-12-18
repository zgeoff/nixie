import { toTagged } from '@zgeoff/std';
import type { ActionID, ActionResult } from '../types.ts';
import { readOnceReplay } from './read-once-replay.ts';
import type { ActDeps } from './types.ts';
import { writeStarted } from './write-new-action.ts';
import type { ClaimedStart, NewAction } from './write-new-action.ts';

// Records the start of an action that must run once before its prepare reaches outside, so a crash in
// the prepare leaves proof that it began, and nothing runs it again.
export function writeClaim(
  deps: ActDeps,
  action: Omit<NewAction, 'before'>,
): Promise<ClaimedStart | { readonly kind: 'replayed'; readonly result: ActionResult }> {
  return deps.context.write(async (ktx) => {
    const key = action.request.journal;
    const replay = key === null ? null : await readOnceReplay(deps, ktx, key, action.inputDigest);

    if (replay !== null) {
      return { kind: 'replayed', result: replay };
    }

    const actionID = toTagged<ActionID>(ktx.newID());

    const started = await writeStarted(deps, ktx, actionID, action);

    return { kind: 'claimed', actionID, startedSeq: started.seq };
  });
}

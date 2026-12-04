import type { AttemptCheck } from '@heynixie/actions';
import { freshTapChecks } from '@heynixie/proposals';
import type { Kysely } from 'kysely';

// An action that needs a fresh tap holds for it when its attempt would go ahead and no tap is held
// for that attempt. A retry, a restart and a paused task each find none, even before the sweep drops
// a barred tap, so each waits for a new one.
export function withFreshTapCheck(check: AttemptCheck, db: Kysely<unknown>): AttemptCheck {
  return async (input) => {
    const verdict = await check(input);

    // An ask on an approved action goes ahead, because the approval stands, so it needs its tap too.
    const isGoing =
      verdict.kind === 'go' || (verdict.kind === 'ask' && input.action.is_approved === 1);

    if (!isGoing) {
      return verdict;
    }

    for (const fresh of freshTapChecks.list()) {
      const target = await fresh.probeAction(db, input.action.action_id);

      if (target !== null && !(await fresh.probeWanted(target.actionID))) {
        return { kind: 'tap' };
      }
    }

    return verdict;
  };
}

import type { Kysely } from 'kysely';
import type { FreshTapCheck, FreshTapTarget } from './fresh-tap-checks';
import { freshTapChecks } from './fresh-tap-checks';
import type { SharedProposal } from './proposal-kind-handler';

export interface FreshTapRead {
  readonly check: FreshTapCheck;
  readonly target: FreshTapTarget;
}

// The first feature check that says the row needs a fresh tap, with its target; null when none does
export async function readFreshTap(
  db: Kysely<unknown>,
  row: SharedProposal,
): Promise<FreshTapRead | null> {
  for (const check of freshTapChecks.list()) {
    const target = await check.probeRow(db, row);

    if (target !== null) {
      return { check, target };
    }
  }

  return null;
}

// The same for a queued action
export async function readActionFreshTap(
  db: Kysely<unknown>,
  actionID: string,
): Promise<FreshTapRead | null> {
  for (const check of freshTapChecks.list()) {
    const target = await check.probeAction(db, actionID);

    if (target !== null) {
      return { check, target };
    }
  }

  return null;
}

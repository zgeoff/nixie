import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type { Feature, KernelPlan } from '../types.ts';
import { DAMAGED_DETAIL } from './constants.ts';
import { findStoredIssue } from './find-stored-issue.ts';
import { parseRecordedActors } from './parse-recorded-actors.ts';
import type { InstallationRefusal } from './types.ts';

export type ActivationPlan = Pick<KernelPlan<readonly Feature[]>, 'store' | 'clock' | 'actors'>;

export type Activation =
  | { readonly kind: 'activated'; readonly installationID: string }
  | InstallationRefusal;

export interface ActivationPoints {
  // Test-only: runs inside the activation's transaction, after its writes and before the commit.
  readonly beforeCommit?: () => Promise<void>;
}

export function activateInstallation(
  plan: ActivationPlan,
  points: ActivationPoints,
): Promise<Activation> {
  return plan.store.withWriteTransaction(async (tx) => {
    const db = KERNEL_OWNER.toTables(tx);

    const row = await db
      .selectFrom('kernel_installation')
      .select(['installation_id', 'state', 'actors'])
      .executeTakeFirst();

    if (row === undefined) {
      return refuse('not-staged', 'the store has no staged installation');
    }

    if (row.state === 'active') {
      return refuse('not-staged', 'the installation is active. Start it instead');
    }

    const recorded = parseRecordedActors(row.actors);

    if (recorded === null) {
      return refuse('installation', DAMAGED_DETAIL);
    }

    const stored = await db
      .selectFrom('kernel_actors')
      .select(['role', 'actor_id as id', 'label'])
      .orderBy('role')
      .execute();

    const roles = new Set(stored.map((actor) => actor.role));

    const missing = plan.actors.find((role) => !roles.has(role.role));

    if (missing !== undefined) {
      return refuse('actors', `the installation has no actor for the role ${missing.role}`);
    }

    const issue = findStoredIssue({ stored, recorded });

    if (issue !== null) {
      return issue;
    }

    await db
      .updateTable('kernel_installation')
      .set({
        state: 'active',
        activated_at_ms: plan.clock.now(),
      })
      .execute();

    await points.beforeCommit?.();

    return { kind: 'activated', installationID: row.installation_id };
  });
}

function refuse(reason: InstallationRefusal['reason'], detail: string): InstallationRefusal {
  return { kind: 'refused', reason, detail };
}

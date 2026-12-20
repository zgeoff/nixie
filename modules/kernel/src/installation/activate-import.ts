import type { Store } from '@heynixie/storage';
import { parsePlainData } from '../act/parse-plain-data.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type { AnyFeature, KernelPlan } from '../types.ts';
import { isImportSummary } from './read-installation.ts';
import type { ImportSummary } from './read-installation.ts';
import type { InstallationRefusal } from './types.ts';

export type ActivationPlan = Pick<KernelPlan<readonly AnyFeature[]>, 'store' | 'clock' | 'actors'>;

export type Activation =
  | { readonly kind: 'activated'; readonly installationID: string }
  | InstallationRefusal;

export interface ActivationPoints {
  // Test-only: runs inside the activation's transaction, after its writes and before the commit.
  readonly beforeCommit?: () => Promise<void>;
}

// The last step of creating an installation, in one commit: marks the staged installation active
// and keeps the summary as given, or none. Refuses unless the store is staged and holds an actor for
// every declared role, so a start never meets a role with no actor.
export function activateImport(
  plan: ActivationPlan,
  summary: ImportSummary | null,
): Promise<Activation> {
  return activateImportAt(plan, () => summary, {});
}

// Reads the summary once, inside the activation's transaction.
export function activateImportAt(
  plan: ActivationPlan,
  readSummary: () => ImportSummary | null,
  points: ActivationPoints,
): Promise<Activation> {
  return withActivation(plan.store, async (db) => {
    const summary = readSummary();
    const plain = summary === null ? null : parsePlainData(summary);

    if (plain !== null && (plain.kind === 'invalid' || !isImportSummary(plain.input))) {
      return refuse(
        'installation',
        'give the summary a sourceFingerprint string and a manifest object of plain JSON',
      );
    }

    const row = await db.selectFrom('kernel_installation').selectAll().executeTakeFirst();

    if (row === undefined) {
      return refuse('not-staged', 'no import staged this store');
    }

    if (row.state === 'active') {
      return refuse('not-staged', 'the import is activated; start the installation instead');
    }

    const stored = await db.selectFrom('kernel_actors').select('role').execute();

    const roles = new Set(stored.map((actor) => actor.role));

    const missing = plan.actors.find((role) => !roles.has(role.role));

    if (missing !== undefined) {
      return refuse('actors', `stage an actor for the role ${missing.role} before activating`);
    }

    await db
      .updateTable('kernel_installation')
      .set({
        state: 'active',
        activated_at_ms: plan.clock.now(),
        summary: plain === null ? null : JSON.stringify(plain.input),
      })
      .execute();

    await points.beforeCommit?.();

    return { kind: 'activated', installationID: row.installation_id };
  });
}

type KernelDb = ReturnType<typeof KERNEL_OWNER.toTables>;

function withActivation(
  store: Store,
  work: (db: KernelDb) => Promise<Activation>,
): Promise<Activation> {
  return store.withWriteTransaction((tx) => work(KERNEL_OWNER.toTables(tx)));
}

function refuse(reason: InstallationRefusal['reason'], detail: string): InstallationRefusal {
  return { kind: 'refused', reason, detail };
}

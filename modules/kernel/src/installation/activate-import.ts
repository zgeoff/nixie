import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { parsePlainData } from '../act/parse-plain-data.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { installationKey } from './installation-key.ts';
import type { OpenedInstallation } from './open-installation.ts';
import { isImportSummary } from './read-installation.ts';
import type { ImportSummary } from './read-installation.ts';
import type { InstallationRefusal } from './types.ts';

export type Activation =
  | { readonly kind: 'activated'; readonly installationID: string }
  | InstallationRefusal;

export interface ActivationPoints {
  // Test-only: runs inside the activation's transaction, after its writes and before the commit.
  readonly beforeCommit?: () => Promise<void>;
}

// The last step of an import, or of an install that stages first, in one commit: marks the staged
// installation active and keeps the summary as given, or none for an install. Refuses unless the
// store is staged.
export function activateImport(
  installation: OpenedInstallation<string>,
  summary: ImportSummary | null,
): Promise<Activation> {
  return activateImportAt(installation, summary, {});
}

export function activateImportAt(
  installation: OpenedInstallation<string>,
  summary: ImportSummary | null,
  points: ActivationPoints,
): Promise<Activation> {
  const held = installation[installationKey];
  const plain = summary === null ? null : parsePlainData(summary);

  if (plain !== null && (plain.kind === 'invalid' || !isImportSummary(plain.input))) {
    return Promise.resolve({
      kind: 'refused',
      reason: 'installation',
      detail: 'give the summary a sourceFingerprint string and a manifest object of plain JSON',
    });
  }

  return withActivation(held.store, async (db) => {
    const row = await db.selectFrom('kernel_installation').selectAll().executeTakeFirst();

    invariant(row !== undefined, 'an opened installation has a row');

    if (row.state === 'active') {
      return refuse('not-staged', 'the import is activated; start the installation instead');
    }

    await db
      .updateTable('kernel_installation')
      .set({
        state: 'active',
        activated_at_ms: held.clock.now(),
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

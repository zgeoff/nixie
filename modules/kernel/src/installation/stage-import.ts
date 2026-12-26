import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import type { EventLog, Store } from '../core-tier/types.ts';
import type { Actor, Feature, ImportedActor, Service } from '../types.ts';
import { buildHeldInstallation } from './build-held-installation.ts';
import type { InstallationParts, InstallationRefused } from './open-installation.ts';
import { readInstallationState } from './read-installation.ts';
import { resolveKernelInstallation } from './resolve-kernel-installation.ts';
import { stageFeatures } from './stage-features.ts';

export interface Staging extends InstallationParts {
  readonly features: readonly Feature[];
  readonly services?: readonly Service[];

  // Actors to keep with these IDs; every other role gets a new one.
  readonly importedActors?: readonly ImportedActor[];
}

export interface StagedImport {
  readonly kind: 'staged';
  readonly installationID: string;

  // Each declared role's actor: the imported ID, or one minted here for a role the import left out.
  readonly actors: ReadonlyMap<string, Actor>;

  // Pass tx and log to importEvents. Refuses once the installation is no longer staged.
  readonly write: <T>(work: (tx: WriteTransaction, log: EventLog) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (tx: ReadTransaction, log: EventLog) => Promise<T>) => Promise<T>;
}

export interface StagePoints {
  // Test-only: runs once the kernel staged the store, before any feature's table is made.
  readonly afterStaging?: () => Promise<void>;
}

// Stages an empty store and makes every feature's and service's tables with no event, so an
// importer's test can write rows next. Every start refuses the store until activateImport commits.
// The caller keeps the store and closes it.
export function stageImport(
  store: Store,
  staging: Staging,
): Promise<StagedImport | InstallationRefused> {
  return stageImportAt(store, staging, {});
}

export async function stageImportAt(
  store: Store,
  staging: Staging,
  points: StagePoints,
): Promise<StagedImport | InstallationRefused> {
  const held = buildHeldInstallation(store, staging, null);

  const resolved = await resolveKernelInstallation(held, 'stage', staging.importedActors ?? []);

  if (resolved.kind === 'refused') {
    return resolved;
  }

  await points.afterStaging?.();

  const staged = await stageFeatures({
    store,
    keyRing: held.keyRing,
    clock: held.clock,
    ids: held.ids,
    actors: held.roles,
    features: staging.features,
    ...(staging.services === undefined ? {} : { services: staging.services }),
  });

  if (staged.kind === 'refused') {
    return staged;
  }

  invariant(staged.installationID === resolved.installationID, 'staging keeps one installation');

  const log = staged.log;

  return {
    kind: 'staged',
    installationID: staged.installationID,
    actors: staged.actors,
    write: (work) =>
      store.withWriteTransaction(async (tx) => {
        const state = await readInstallationState(tx);

        if (state !== 'staged') {
          throw new Error('the import is no longer staged; start the installation instead');
        }

        return work(tx, log);
      }),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
  };
}

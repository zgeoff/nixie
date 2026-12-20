import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import type { EventLog } from '../core-tier/types.ts';
import { addUseProjections } from '../host/add-use-projections.ts';
import { collectFeatures } from '../host/collect-features.ts';
import { collectServices } from '../host/collect-services.ts';
import { openLoggedStore } from '../host/start-host.ts';
import type { OpenPoints } from '../host/start-host.ts';
import type { Actor, AnyFeature, HostPlan, ImportedActor, StartResult } from '../types.ts';
import { readInstallationState } from './read-installation.ts';

export type StagePlan = Pick<
  HostPlan<readonly AnyFeature[]>,
  'store' | 'keyRing' | 'clock' | 'ids' | 'features' | 'actors' | 'services'
>;

export interface StagedImport {
  readonly kind: 'staged';
  readonly installationID: string;

  // Each declared role's actor: the imported ID, or one minted here for a role the import left out.
  readonly actors: ReadonlyMap<string, Actor>;

  // Pass tx and log to importEvents. Refuses once the installation is no longer staged.
  readonly write: <T>(work: (tx: WriteTransaction, log: EventLog) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (tx: ReadTransaction, log: EventLog) => Promise<T>) => Promise<T>;
}

export type StageRefusal = Extract<StartResult<never>, { kind: 'refused' }>;

// On an empty store: migrates, binds the key ring, writes the imported actors and records the
// installation as staged, all with no event, so importEvents can run next. A plain start refuses the
// store until activateImport commits. The caller keeps the store and closes it.
export function stageImport(
  plan: StagePlan,
  importedActors: readonly ImportedActor[],
): Promise<StagedImport | StageRefusal> {
  return stageImportAt(plan, importedActors, {});
}

export async function stageImportAt(
  plan: StagePlan,
  importedActors: readonly ImportedActor[],
  points: OpenPoints,
): Promise<StagedImport | StageRefusal> {
  const services = plan.services ?? [];
  const usedServices = collectServices(services, plan.features);

  if (usedServices.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: usedServices.issue };
  }

  // Each service's owner stages beside the features, so the import can write the service's tables.
  const features = addUseProjections(services, usedServices);
  const collected = collectFeatures(features);

  if (collected.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: collected.issue };
  }

  const opened = await openLoggedStore(
    { ...plan, features },
    {
      step: 'stage',
      declared: plan.actors,
      imported: importedActors,
      nowMs: plan.clock.now(),
      ids: plan.ids,
    },
    points,
  );

  if (opened.kind === 'refused') {
    return opened;
  }

  const log = opened.log;

  return {
    kind: 'staged',
    installationID: opened.installation.installationID,
    actors: opened.installation.actors,
    write: (work) =>
      plan.store.withWriteTransaction(async (tx) => {
        const state = await readInstallationState(tx);

        if (state !== 'staged') {
          throw new Error('the import is no longer staged; start the installation instead');
        }

        return work(tx, log);
      }),
    read: (work) => plan.store.withReadTransaction((tx) => work(tx, log)),
  };
}

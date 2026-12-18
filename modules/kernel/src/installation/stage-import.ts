import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import type { EventLog } from '../core-tier/types.ts';
import { collectFeatures } from '../host/collect-features.ts';
import { collectServices } from '../host/collect-services.ts';
import { openLoggedStore } from '../host/start-host.ts';
import type { AnyFeature, Service, StartResult } from '../types.ts';
import { installationKey } from './installation-key.ts';
import type { OpenedInstallation } from './open-installation.ts';
import { readInstallationState } from './read-installation.ts';

export interface ImportSetUp {
  readonly features: readonly AnyFeature[];
  readonly services?: readonly Service[];
}

export interface StagedImport {
  readonly kind: 'staged';

  // Pass tx and log to importEvents. Refuses once the installation is no longer staged.
  readonly write: <T>(work: (tx: WriteTransaction, log: EventLog) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (tx: ReadTransaction, log: EventLog) => Promise<T>) => Promise<T>;
}

export type StageRefusal = Extract<StartResult<never>, { kind: 'refused' }>;

// Makes the tables of every feature and service on an installation opened to stage, with no event,
// so importEvents can run next. A plain start refuses the store until activateImport commits. The
// caller keeps the store and closes it.
export async function stageImport(
  installation: OpenedInstallation<string>,
  setUp: ImportSetUp,
): Promise<StagedImport | StageRefusal> {
  const held = installation[installationKey];
  const services = collectServices(setUp.services ?? [], setUp.features);

  if (services.kind === 'refused') {
    return { kind: 'refused', reason: 'service', detail: services.issue };
  }

  const collected = collectFeatures(services.owners);

  if (collected.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: collected.issue };
  }

  const opened = await openLoggedStore(
    { ...held, features: services.owners },
    {
      step: 'conversion',
      declared: held.roles,
      imported: [],
      nowMs: held.clock.now(),
      ids: held.ids,
    },
    {},
  );

  if (opened.kind === 'refused') {
    return opened;
  }

  const log = opened.log;

  return {
    kind: 'staged',
    write: (work) =>
      held.store.withWriteTransaction(async (tx) => {
        const state = await readInstallationState(tx);

        if (state !== 'staged') {
          throw new Error('the import is no longer staged; start the installation instead');
        }

        return work(tx, log);
      }),
    read: (work) => held.store.withReadTransaction((tx) => work(tx, log)),
  };
}

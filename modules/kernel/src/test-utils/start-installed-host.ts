import { allowAll } from '../authoring/allow-all.ts';
import { listOperations } from '../authoring/list-operations.ts';
import type { Store } from '../core-tier/types.ts';
import { startHost } from '../host/start-host.ts';
import { openInstallation } from '../installation/open-installation.ts';
import type { InstallationOptions } from '../installation/open-installation.ts';
import type { AnyFeature, HostSetUp, OperationsOf, Service, StartResult } from '../types.ts';

export interface InstalledHostOptions<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[],
>
  extends
    InstallationOptions<string>,
    Pick<HostSetUp<Features, Services>, 'resultsKeptMs' | 'scrubText' | 'stopTimeoutMs'> {
  readonly features: Features;
  readonly services?: Services;

  // allowAll by default.
  readonly policy?: HostSetUp<Features>['policy'];

  // Takes every late notice and drops it by default.
  readonly outbox?: HostSetUp<Features>['outbox'];
}

// Opens the installation and starts a host on it as a distribution does, with the worker loops
// running and every installed operation in the table. A refusal closes the store.
export async function startInstalledHost<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[] = readonly [],
>(
  store: Store,
  options: InstalledHostOptions<Features, Services>,
): Promise<StartResult<OperationsOf<Features, Services>>> {
  const {
    features,
    services,
    policy,
    outbox,
    resultsKeptMs,
    scrubText,
    stopTimeoutMs,
    ...opening
  } = options;

  const installation = await openInstallation(store, opening);

  if (installation.kind === 'refused') {
    await store.close();

    return installation;
  }

  return startHost<Features, Services>(installation, {
    features,
    ...(services === undefined ? {} : { services }),
    capabilities: {
      rows: listOperations(features, services).map((operation) => operation.name),
      callers: features.flatMap((feature) => feature.usableBy),
      bringers: features.flatMap((feature) => (feature.features === null ? [] : [feature.name])),
    },
    policy: policy ?? allowAll,
    outbox: outbox ?? (() => Promise.resolve({ kind: 'delivered' })),
    ...(resultsKeptMs === undefined ? {} : { resultsKeptMs }),
    ...(scrubText === undefined ? {} : { scrubText }),
    ...(stopTimeoutMs === undefined ? {} : { stopTimeoutMs }),
  });
}

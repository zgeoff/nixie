import { allowAll } from '../authoring/allow-all.ts';
import type { Store } from '../core-tier/types.ts';
import { startHost } from '../host/start-host.ts';
import type { StartOptions } from '../host/start-host.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { openInstallation } from '../installation/open-installation.ts';
import type { InstallationParts, StoreGuards } from '../installation/open-installation.ts';
import type { Actor, Feature, HostPlan, OperationsOf, Service, StartResult } from '../types.ts';
import { buildTestCapabilities } from './build-test-capabilities.ts';

export interface InstalledHostOptions<
  Features extends readonly Feature[],
  Services extends readonly Service[],
>
  extends
    InstallationParts,
    Partial<StoreGuards>,
    StartOptions,
    Partial<Omit<HostPlan<Features, Services>, 'features' | 'services'>> {
  readonly features: Features;
  readonly services?: Services;

  // Creates the installation first, without starter actions.
  readonly isNew?: boolean;
}

type InstalledStart<Result extends StartResult<never>> =
  | (Extract<Result, { kind: 'started' }> & { readonly actors: Readonly<Record<string, Actor>> })
  | Extract<Result, { kind: 'refused' }>;

// Opens the installation and starts a host on it as a distribution does, with the worker loops
// running. Left out, the policy allows all, nothing is scrubbed and every late notice
// is taken. The result carries the actor of each role too. A refusal closes the store.
export async function startInstalledHost<
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(
  store: Store,
  options: InstalledHostOptions<Features, Services>,
): Promise<InstalledStart<StartResult<OperationsOf<Features, Services>>>> {
  if (options.isNew === true) {
    const created = await createInstallation(
      { ...store, close: () => Promise.resolve() },
      { ...options, build: () => ({ plan: buildTestPlan(options) }) },
    );

    if (created.kind === 'refused') {
      await store.close();

      return created;
    }
  }

  const installation = await openInstallation(store, {
    rootKeyTexts: [],
    ...options,
  });

  if (installation.kind === 'refused') {
    await store.close();

    return installation;
  }

  const limits =
    options.stopTimeoutMs === undefined ? {} : { stopTimeoutMs: options.stopTimeoutMs };

  const started = await startHost<Features, Services>(installation, buildTestPlan(options), limits);

  return started.kind === 'started' ? { ...started, actors: installation.actors } : started;
}

// The plan of a test's host, with the defaults above for each part the test leaves out.
export function buildTestPlan<
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(
  options: Pick<InstalledHostOptions<Features, Services>, keyof HostPlan<Features, Services>>,
): HostPlan<Features, Services> {
  return {
    features: options.features,
    ...(options.services === undefined ? {} : { services: options.services }),
    capabilities: options.capabilities ?? buildTestCapabilities(options.features, options.services),
    policy: options.policy ?? allowAll,
    policyTimeoutMs: options.policyTimeoutMs ?? 5000,
    yourActorID: options.yourActorID ?? 'owner',
    whenUnknown: { read: 'ask', change: 'ask' },
    ...(options.resultsKeptMs === undefined ? {} : { resultsKeptMs: options.resultsKeptMs }),
    scrubText: options.scrubText ?? keepText,
    scrubPayload: options.scrubPayload ?? ((event) => event.payload),
    outbox: options.outbox ?? (() => Promise.resolve({ kind: 'delivered' })),
    log: options.log ?? (() => {}),
    ...(options.readFileFacts === undefined ? {} : { readFileFacts: options.readFileFacts }),
    ...(options.ports === undefined ? {} : { ports: options.ports }),
    ...(options.network === undefined ? {} : { network: options.network }),
  };
}

function keepText(text: string): string {
  return text;
}

import invariant from 'tiny-invariant';
import { startKernelHost, toKernelPlan } from '../host/start-host.ts';
import type { KernelStartOptions } from '../host/start-host.ts';
import { installationKey } from '../installation/installation-key.ts';
import type { OpenedInstallation } from '../installation/open-installation.ts';
import type { Feature, HostPlan, OperationsOf, Service, StartResult } from '../types.ts';
import { makeFailWorker } from './make-fail-worker.ts';
import { makeRunWorker } from './make-run-worker.ts';

type Started<Features extends readonly Feature[], Services extends readonly Service[]> = Extract<
  StartResult<OperationsOf<Features, Services>>,
  { kind: 'started' }
>;

export type ManualStart<Features extends readonly Feature[], Services extends readonly Service[]> =
  | (Started<Features, Services> & {
      // Does one round of a worker's work, such as kernel.due or garden.water, at the clock's time.
      // stopping ends the round early, as a stop of the host does.
      readonly runWorker: (name: string, stopping?: AbortSignal) => Promise<number | null>;

      // Reports a round that failed for the reason, as the worker's own loop would.
      readonly failWorker: (name: string, reason: string) => Promise<void>;
    })
  | Extract<StartResult<never>, { kind: 'refused' }>;

// Starts a distribution's plan on its opened installation as startHost does, but starts no worker
// loop: a worker works only when the test runs it. held sends attempt nothing either. A refusal
// closes the store.
export async function startManualHost<
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(
  installation: OpenedInstallation,
  plan: HostPlan<Features, Services>,
  sends: NonNullable<KernelStartOptions['sends']>,
): Promise<ManualStart<Features, Services>> {
  const held = installation[installationKey];

  const started = await startKernelHost(toKernelPlan(installation, plan), {
    step: 'start',
    workers: 'manual',
    sends,
    upgrade: held,
  });

  if (started.result.kind === 'refused') {
    return started.result;
  }

  const opened = started.opened;

  invariant(opened !== null, 'a started host has its kernel');

  const deps = { env: opened.env, log: opened.context.log, ids: held.ids, clock: held.clock };

  return {
    ...started.result,
    runWorker: makeRunWorker(plan, { opened, services: started.services, deps }),
    failWorker: makeFailWorker(opened),
  };
}

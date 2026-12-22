import type { EventLog } from '../core-tier/types.ts';
import { addUseProjections } from '../host/add-use-projections.ts';
import { collectFeatures } from '../host/collect-features.ts';
import { collectServices } from '../host/collect-services.ts';
import { openLoggedStore } from '../host/open-logged-store.ts';
import type { Actor, Feature, KernelPlan, StartResult } from '../types.ts';

export type StagePlan = Pick<
  KernelPlan<readonly Feature[]>,
  'store' | 'keyRing' | 'clock' | 'ids' | 'features' | 'actors' | 'services'
>;

export interface StagedFeatures {
  readonly kind: 'staged';
  readonly installationID: string;
  readonly log: EventLog;
  readonly actors: ReadonlyMap<string, Actor>;
}

// On a staged installation: checks every feature and service, then migrates their tables with no
// event, so an import can write their rows.
export async function stageFeatures(
  plan: StagePlan,
): Promise<StagedFeatures | Extract<StartResult<never>, { kind: 'refused' }>> {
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
      step: 'conversion',
      declared: plan.actors,
      imported: [],
      nowMs: plan.clock.now(),
      ids: plan.ids,
    },
    {},
  );

  if (opened.kind === 'refused') {
    return opened;
  }

  return {
    kind: 'staged',
    installationID: opened.installation.installationID,
    log: opened.log,
    actors: opened.installation.actors,
  };
}

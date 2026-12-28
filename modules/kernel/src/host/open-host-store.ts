import type { Feature, InstalledUse, KernelPlan, StartResult } from '../types.ts';
import { addUseProjections } from './add-use-projections.ts';
import { collectCauseTypes } from './collect-cause-types.ts';
import { collectFeatures } from './collect-features.ts';
import type { CollectedFeatures } from './collect-features.ts';
import { collectServices } from './collect-services.ts';
import { findCapabilitiesIssue } from './find-capabilities-issue.ts';
import { findWakeTypeIssue } from './find-wake-type-issue.ts';
import { openLoggedStore } from './open-logged-store.ts';
import type { LoggedStore, OpenPoints } from './open-logged-store.ts';

type Refusal = Extract<StartResult<never>, { kind: 'refused' }>;

export interface OpenedStore
  extends LoggedStore, Omit<Extract<CollectedFeatures, { kind: 'collected' }>, 'kind'> {
  readonly features: readonly Feature[];
  readonly uses: ReadonlyMap<string, readonly InstalledUse[]>;
}

// An installation without starter actions only migrates and replays. It starts no service.
export async function openHostStore(
  plan: KernelPlan<readonly Feature[]>,
  mode: 'start' | 'setup' | 'migrate',
  points: OpenPoints,
): Promise<OpenedStore | Refusal> {
  const services = plan.services ?? [];
  const installed = collectServices(services, plan.features);

  if (installed.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: installed.issue };
  }

  const features = addUseProjections(services, installed);
  const collected = collectFeatures(features);

  if (collected.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: collected.issue };
  }

  if (mode !== 'migrate') {
    const issue = findHostRefusal(plan, features, installed.rowNames);

    if (issue !== null) {
      return issue;
    }
  }

  const logged = await openLoggedStore(
    { ...plan, features },
    {
      step: mode === 'start' ? 'start' : 'setup',
      declared: plan.actors,
      nowMs: plan.clock.now(),
      ids: plan.ids,
    },
    points,
  );

  if (logged.kind === 'refused') {
    return logged;
  }

  return {
    ...logged,
    features,
    uses: installed.uses,
    operations: collected.operations,
    shortIDPrefixes: collected.shortIDPrefixes,
    forgetKinds: collected.forgetKinds,
  };
}

function findHostRefusal(
  plan: KernelPlan<readonly Feature[]>,
  features: readonly Feature[],
  rowNames: readonly string[],
): Refusal | null {
  if (typeof plan.policy !== 'function') {
    return { kind: 'refused', reason: 'installation', detail: 'start needs a policy' };
  }

  const capabilitiesIssue = findCapabilitiesIssue(plan.capabilities, features, rowNames);

  if (capabilitiesIssue !== null) {
    return { kind: 'refused', reason: 'capabilities', detail: capabilitiesIssue };
  }

  const wakeIssue = findWakeTypeIssue(features, collectCauseTypes(features));

  return wakeIssue === null ? null : { kind: 'refused', reason: 'installation', detail: wakeIssue };
}

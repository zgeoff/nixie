import { typeCapability } from '../host/type-capability.ts';
import type { Actor, Capability, Host, OperationMap } from '../types.ts';
import { listAllReach } from './list-all-reach.ts';
import type { CapabilityPlan } from './types.ts';

// A test's grant of every operation the plan installs, but the excluded ones, and of whatever each
// feature brings.
export function capabilityAllExcept<Ops extends OperationMap, Excluded extends keyof Ops & string>(
  host: Host<Ops>,
  plan: CapabilityPlan,
  actor: Actor,
  exclude: readonly Excluded[],
): Capability<Omit<Ops, Excluded>> {
  return typeCapability<Omit<Ops, Excluded>>(
    host.capability(actor, listAllReach<Ops>(plan, exclude)),
  );
}

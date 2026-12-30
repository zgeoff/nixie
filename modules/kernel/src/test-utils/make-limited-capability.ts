import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { createCapability } from '../host/create-capability.ts';
import type { OpenedKernel } from '../host/open-kernel.ts';
import type { Actor, UntypedCapability } from '../types.ts';

interface CapabilityHolder {
  readonly actor?: Actor;
  readonly cause?: readonly SubjectRef[];
}

export type LimitedCapability = (
  reach: readonly string[],
  onlyUses: readonly UseLimit[],
  holder?: CapabilityHolder,
) => UntypedCapability;

// Grants capabilities that may use only the listed things of each type, as a service grants one.
export function makeLimitedCapability(
  opened: OpenedKernel,
  defaultActor: Actor,
): LimitedCapability {
  return (reach, onlyUses, holder = {}) => {
    const cause = holder.cause ?? [];

    return createCapability(
      {
        actions: opened.actions,
        context: opened.context,
        env: opened.env,
        causeTypes: new Set(cause.map((subject) => subject.type)),
      },
      {
        actor: holder.actor ?? defaultActor,
        reach,
        cause,
        onlyUses,
        run: null,
        inspection: false,
        transport: null,
      },
    );
  };
}

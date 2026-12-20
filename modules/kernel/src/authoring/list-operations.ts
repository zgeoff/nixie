import { KERNEL_OPERATION_FACTS } from '../kernel-ops/constants.ts';
import type { AnyFeature, Effect, Listing, Service } from '../types.ts';

// Every operation a host started with these features and services offers, before it starts: each
// service's, each feature's, each one a feature brings now, and the kernel's. Ask it each time,
// because a brought feature comes and goes.
export function listOperations(
  features: readonly AnyFeature[],
  services: readonly Service[] = [],
): readonly Pick<Listing, 'operation' | 'effects' | 'content'>[] {
  const brought = features.flatMap((feature) => feature.features?.() ?? []);
  const owners = [...services.flatMap((service) => service.owner ?? []), ...features, ...brought];

  return [
    ...owners.flatMap((owner) =>
      Object.entries(owner.operations).map(([operation, declared]) => ({
        operation,
        effects: declared.effects ?? (isEffect(operation) ? [operation] : []),
        content: declared.content ?? null,
      })),
    ),
    ...KERNEL_OPERATION_FACTS,
  ];
}

// An operation's name is <feature>.<action>, which start checks, so it is always its own effect.
function isEffect(name: string): name is Effect {
  return name.includes('.');
}

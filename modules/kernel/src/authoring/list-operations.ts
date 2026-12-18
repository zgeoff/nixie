import { KERNEL_OPERATIONS } from '../kernel-ops/build-kernel-operations.ts';
import type { AnyFeature, Service } from '../types.ts';

// What a rule may know of an operation before the host runs.
export interface InstalledOperationFacts {
  readonly name: string;

  // What it may do. One that declares none is its own effect.
  readonly effects: readonly string[];

  // The fields that hold free text, or null when the operation marks none.
  readonly content: readonly string[] | null;
}

// Every operation that a host started with these has now: the kernel's, the services' and those of
// features that another brings.
export function listOperations(
  features: readonly AnyFeature[],
  services: readonly Service[] = [],
): readonly InstalledOperationFacts[] {
  const brought = features.flatMap((feature) => feature.features?.() ?? []);
  const owners = [...services.flatMap((service) => service.owner ?? []), ...features, ...brought];

  return [
    ...owners.flatMap((owner) =>
      Object.entries(owner.operations).map(([name, operation]) => ({
        name,
        effects: operation.effects ?? [name],
        content: operation.content ?? null,
      })),
    ),
    ...Object.entries(KERNEL_OPERATIONS).map(([name, { content }]) => ({
      name,
      effects: [name],
      content,
    })),
  ];
}

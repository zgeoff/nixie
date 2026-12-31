import type { OwnedEventMigrations } from '../core-tier/types.ts';
import { kitKey } from '../feature-kit/kit-key.ts';
import { KERNEL_EVENT_MIGRATIONS, KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type { Feature } from '../types.ts';

// Every owner's event migrations, in the order a start runs them: the kernel's, then each feature's in
// the order the plan lists it.
export function listEventMigrations(features: readonly Feature[]): readonly OwnedEventMigrations[] {
  return [
    { owner: KERNEL_OWNER.name, migrations: KERNEL_EVENT_MIGRATIONS },
    ...features.map((feature) => ({
      owner: feature.name,
      migrations: feature[kitKey].eventMigrations,
    })),
  ];
}

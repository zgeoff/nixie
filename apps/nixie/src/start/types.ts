import type { Actor, AnyScope, Feature } from '@heynixie/kernel';
import type { secrets } from '@heynixie/secrets';
import type { NIXIE_ROLES } from './constants.ts';

export type NixieRole = keyof typeof NIXIE_ROLES;

// The installation's actors by the roles the distribution declares.
export type Actors = Readonly<Record<NixieRole, Actor>>;

export interface HostRefusal {
  readonly kind: 'refused';
  readonly reason: string;
  readonly detail: string;
}

// Builds the features a test adds to the plan from the vault the plan holds, with their rows in
// the added rows. Each is typed with no operations, so its own never widen the distribution's.
export type BuildAddedFeatures = (
  vault: ReturnType<typeof secrets.create>,
  // oxlint-disable-next-line typescript/no-generated-empty-object-type -- the empty map adds nothing to the operations the host types
) => readonly Feature<AnyScope, Record<never, never>>[];

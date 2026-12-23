import type { Actor, AnyScope, Feature } from '@heynixie/kernel';
import type { NIXIE_ROLES } from './constants.ts';

export type NixieRole = keyof typeof NIXIE_ROLES;

// The installation's actors by the roles the distribution declares.
export type Actors = Readonly<Record<NixieRole, Actor>>;

// A feature whose operations the host's types don't name, so a caller reaches them by name alone.
// oxlint-disable-next-line typescript/no-generated-empty-object-type -- the empty map adds nothing to the operations the host types
export type UntypedFeature = Feature<AnyScope, Record<never, never>>;

// The files that a deployment mounts for nixie, such as the one that holds the model's key.
export interface MountedFiles {
  readonly readText: (path: string) => Promise<string>;

  // Each secret that was read from one, for the vault to scrub. It grows with each read.
  readonly secrets: Set<string>;
}

export interface HostRefusal {
  readonly kind: 'refused';
  readonly reason: string;
  readonly detail: string;
}

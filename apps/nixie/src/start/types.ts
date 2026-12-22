import type { Actor, AnyScope, Feature } from '@heynixie/kernel';
import type { NIXIE_ROLES } from './constants.ts';

export type NixieRole = keyof typeof NIXIE_ROLES;

// The installation's actors by the roles the distribution declares.
export type Actors = Readonly<Record<NixieRole, Actor>>;

// A feature whose operations the host's types don't name, so a caller reaches them by name alone.
// oxlint-disable-next-line typescript/no-generated-empty-object-type -- the empty map adds nothing to the operations the host types
export type UntypedFeature = Feature<AnyScope, Record<never, never>>;

export interface HostRefusal {
  readonly kind: 'refused';
  readonly reason: string;
  readonly detail: string;
}

import type { Actor } from '@heynixie/kernel';
import type { NIXIE_ROLES } from './constants.ts';

export type NixieRole = keyof typeof NIXIE_ROLES;

// The installation's actors by the roles the distribution declares.
export type Actors = Readonly<Record<NixieRole, Actor>>;

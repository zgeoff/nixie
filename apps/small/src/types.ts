import type { Actor } from '@heynixie/kernel';
import type { ROLES } from './constants.ts';
import type { startSmall } from './start-small.ts';

// The installation's actors, by role.
export type Actors = Readonly<Record<keyof typeof ROLES, Actor>>;

export interface Refusal {
  readonly kind: 'refused';
  readonly reason: string;
  readonly detail: string;
}

export type StartedSmall = Extract<
  Awaited<ReturnType<typeof startSmall>>,
  { readonly kind: 'started' }
>;

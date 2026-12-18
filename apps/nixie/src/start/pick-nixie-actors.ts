import type { Actor } from '@heynixie/kernel';
import type { NIXIE_ROLES } from './constants.ts';

export type NixieRole = keyof typeof NIXIE_ROLES;

export interface NixieActors {
  readonly owner: Actor;
  readonly assistant: Actor;

  // Runs the commands typed on the host, such as issuing the first sign-in code.
  readonly host: Actor;

  // Signs a browser in before it has a session.
  readonly signIn: Actor;
}

// The installation's actors by the names the distribution's code uses.
export function pickNixieActors(stored: Readonly<Record<NixieRole, Actor>>): NixieActors {
  return {
    owner: stored.owner,
    assistant: stored.assistant,
    host: stored.host,
    signIn: stored['sign-in'],
  };
}

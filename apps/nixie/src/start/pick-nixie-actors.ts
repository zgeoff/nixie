import type { Actor } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

export interface NixieActors {
  readonly owner: Actor;
  readonly assistant: Actor;

  // Runs the commands typed on the host, such as issuing the first sign-in code.
  readonly host: Actor;

  // Signs a browser in before it has a session.
  readonly signIn: Actor;
}

// The installation's actors by the roles the distribution declares.
export function pickNixieActors(stored: ReadonlyMap<string, Actor>): NixieActors {
  const owner = stored.get('owner');
  const assistant = stored.get('assistant');
  const host = stored.get('host');
  const signIn = stored.get('sign-in');

  invariant(
    owner !== undefined && assistant !== undefined && host !== undefined && signIn !== undefined,
    'the host started without one of the roles the distribution declares',
  );

  return { owner, assistant, host, signIn };
}

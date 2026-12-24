import { refuse } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerList } from '../servers/create-server-list.ts';
import type { ConnectedServer, SignInAccess } from '../types.ts';

export const signInRefusal = z.object({
  kind: z.enum(['not-connected', 'takes-a-key', 'no-site', 'no-address']),
  server: z.string(),
});

export type SignInRefusal = z.output<typeof signInRefusal>;

export type SignInServer = ConnectedServer & { readonly access: SignInAccess };

export type FoundSignIn =
  | { readonly kind: 'found'; readonly server: SignInServer }
  | { readonly kind: 'refused'; readonly refusal: SignInRefusal };

// The connected server of this name that the user signs in to.
export function pickSignInServer(list: Pick<ServerList, 'findNamed'>, name: string): FoundSignIn {
  const server = list.findNamed(name);

  if (server === null) {
    return { kind: 'refused', refusal: { kind: 'not-connected', server: name } };
  }

  const access = server.access;

  return access.kind === 'key'
    ? { kind: 'refused', refusal: { kind: 'takes-a-key', server: name } }
    : { kind: 'found', server: { ...server, access } };
}

export function describeSignInRefusal(refusal: SignInRefusal): string {
  return {
    'not-connected': `No server called ${refusal.server} is connected.`,
    'takes-a-key': `${refusal.server} takes a key, so there is nothing to sign in to.`,
    'no-site': `nixie has not found where to sign in to ${refusal.server} yet.`,
    'no-address': 'A sign-in needs nixie to have a web address of its own.',
  }[refusal.kind];
}

export function checkSignInServer(list: Pick<ServerList, 'findNamed'>, name: string) {
  const found = pickSignInServer(list, name);

  return found.kind === 'refused' ? refuse(found.refusal) : undefined;
}

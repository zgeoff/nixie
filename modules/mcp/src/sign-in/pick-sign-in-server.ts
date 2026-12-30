import { refuse } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerList } from '../servers/create-server-list.ts';
import type { ConnectedServer } from '../types.ts';

export const signInRefusal = z.object({
  kind: z.enum(['not-connected', 'own-machine', 'no-site', 'no-address']),
  server: z.string(),
});

export type SignInRefusal = z.output<typeof signInRefusal>;

export type FoundSignIn =
  | { readonly kind: 'found'; readonly server: ConnectedServer }
  | { readonly kind: 'refused'; readonly refusal: SignInRefusal };

type SignInList = Pick<ServerList, 'findNamed' | 'localOrigins'>;

// The connected server of this name that the user signs in to. Nothing goes to a server before its
// sign-in, so one on nixie's own machine ends here, even when it was connected before the user let other
// work reach its address.
export function pickSignInServer(list: SignInList, name: string): FoundSignIn {
  const server = list.findNamed(name);

  if (server === null) {
    return { kind: 'refused', refusal: { kind: 'not-connected', server: name } };
  }

  if (list.localOrigins.has(server.address.origin)) {
    return { kind: 'refused', refusal: { kind: 'own-machine', server: name } };
  }

  return server.access.keyRef === undefined
    ? { kind: 'found', server }
    : { kind: 'refused', refusal: { kind: 'no-site', server: name } };
}

export function describeSignInRefusal(refusal: SignInRefusal): string {
  return {
    'not-connected': `No server called ${refusal.server} is connected.`,
    'own-machine': "nixie uses no tool server on nixie's own machine.",
    'no-site': `nixie has not found where to sign in to ${refusal.server} yet.`,
    'no-address': 'A sign-in needs nixie to have a web address of its own.',
  }[refusal.kind];
}

export function checkSignInServer(list: SignInList, name: string) {
  const found = pickSignInServer(list, name);

  return found.kind === 'refused' ? refuse(found.refusal) : undefined;
}

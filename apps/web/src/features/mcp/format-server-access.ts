import type { ShownServer } from './types.ts';

// How a server is connected, in a few words.
export function formatServerAccess(server: ShownServer): string {
  if (server.access === 'signed-in') {
    return 'Signed in';
  }

  return server.signIn.isEnded ? 'The sign-in ended' : 'Needs you to sign in';
}

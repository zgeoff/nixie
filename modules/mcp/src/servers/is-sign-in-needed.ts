import type { ConnectedServer } from '../types.ts';

export function isSignInNeeded(server: Pick<ConnectedServer, 'access'>): boolean {
  const access = server.access;

  return access.kind === 'sign-in' && (access.tokenRef === null || access.isEnded);
}

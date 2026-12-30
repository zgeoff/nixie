import type { ConnectedServer } from '../types.ts';

export function isSignInNeeded(server: Pick<ConnectedServer, 'access'>): boolean {
  const access = server.access;

  return access.keyRef === undefined && (access.tokenRef === null || access.isEnded);
}

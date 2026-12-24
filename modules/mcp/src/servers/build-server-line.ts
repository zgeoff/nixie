import type { FeatureNetwork } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ConnectedServer, Seals, ServerLine } from '../types.ts';

// A server that needs a sign-in has no line, so the caller asks about that first.
export function buildServerLine(
  server: ConnectedServer,
  network: FeatureNetwork,
  seals: Seals,
): ServerLine {
  const access = server.access;
  const line = { url: server.address.url, network, access: access.kind };

  if (access.kind === 'key') {
    return { ...line, secret: seals.keys.seal(access.keyRef) };
  }

  invariant(access.tokenRef !== null, 'a server that you signed in to has a token');

  return { ...line, secret: seals.signIns.seal(access.tokenRef) };
}

import type { FeatureNetwork } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ConnectedServer, ServerLine, ServerSecrets } from '../types.ts';

// A server that needs a sign-in has no line, so the caller asks about that first.
export function buildServerLine(
  server: ConnectedServer,
  network: FeatureNetwork,
  secrets: ServerSecrets,
): ServerLine {
  const keyRef = server.access.keyRef;

  if (keyRef !== undefined) {
    return { url: server.address.url, network, secret: secrets.keys.seal(keyRef), usesKey: true };
  }

  const tokenRef = server.access.tokenRef;

  invariant(tokenRef !== null, 'a server that you signed in to has a token');

  return { url: server.address.url, network, secret: secrets.signIns.seal(tokenRef) };
}

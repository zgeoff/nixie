import type { FeatureNetwork } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ConnectedServer, ServerLine, SignIns } from '../types.ts';

// A server that needs a sign-in has no line, so the caller asks about that first.
export function buildServerLine(
  server: ConnectedServer,
  network: FeatureNetwork,
  signIns: Pick<SignIns, 'seal'>,
): ServerLine {
  const tokenRef = server.access.tokenRef;

  invariant(tokenRef !== null, 'a server that you signed in to has a token');

  return { url: server.address.url, network, secret: signIns.seal(tokenRef) };
}

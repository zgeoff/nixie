import type { Feature } from '@heynixie/kernel';
import type { ConnectedServer } from '../types.ts';
import type { ServerList } from './create-server-list.ts';

// One feature for each server whose tools are listed, built again only once the server changed. The
// kernel asks for them each time it lists what nixie can do.
export function makeServerFeatures(
  list: Pick<ServerList, 'list'>,
  buildFeature: (server: ConnectedServer) => Feature,
): () => readonly Feature[] {
  const built = new WeakMap<ConnectedServer, Feature>();

  return () =>
    list
      .list()
      .filter((server) => server.listing !== null)
      .map((server) => {
        const feature = built.get(server) ?? buildFeature(server);

        built.set(server, feature);

        return feature;
      });
}

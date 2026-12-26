import type { ServerList } from '../servers/create-server-list.ts';
import type { PickOffer } from '../types.ts';

// The kinds of place that the tool of a connected server goes to, by its full name, such as garden.dig:
// the server, and the kind of each recipient that a correction names. null for a tool that only reads,
// and for one of no server.
export function pickPlaceKinds(
  list: Pick<ServerList, 'findNamed'>,
  pickOffer: PickOffer,
  operation: string,
): readonly string[] | null {
  const dot = operation.indexOf('.');
  const server = list.findNamed(operation.slice(0, dot));

  if (server === null) {
    return null;
  }

  const tool = pickOffer(server).tools.find((one) => one.name === operation.slice(dot + 1));

  return tool === undefined || tool.isReadOnly
    ? null
    : [...new Set(['server', ...Object.values(tool.correction?.destinations ?? {})])];
}

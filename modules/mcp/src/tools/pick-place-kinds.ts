import type { ServerList } from '../servers/create-server-list.ts';

// The kinds of place that the tool of a connected server goes to, by its full name, such as garden.dig.
// null for a tool that only reads, and for one of no server.
export function pickPlaceKinds(
  list: Pick<ServerList, 'findNamed'>,
  operation: string,
): readonly string[] | null {
  const dot = operation.indexOf('.');
  const server = list.findNamed(operation.slice(0, dot));
  const tool = server?.listing?.tools.find((listed) => listed.name === operation.slice(dot + 1));

  return tool === undefined || tool.isReadOnly ? null : ['server'];
}

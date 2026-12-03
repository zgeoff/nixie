import { findServerIDClash } from '@heynixie/mcp';

export function assertNoServerIDClash(
  serverIDs: readonly string[],
  tools: readonly { readonly name: string }[],
): void {
  const clash = findServerIDClash(
    serverIDs,
    tools.map((tool) => tool.name),
  );

  if (clash !== null) {
    throw new Error(
      `the mcp server ID ${clash.serverID} is the first segment of the tool ${clash.tool}; rename the server`,
    );
  }
}

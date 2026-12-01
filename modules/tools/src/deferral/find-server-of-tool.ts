// The ID of the MCP server that owns the tool, or null for a tool of nixie's own.
export function findServerOfTool(name: string, serverIDs: readonly string[]): string | null {
  return serverIDs.find((serverID) => name.startsWith(`${serverID}.`)) ?? null;
}

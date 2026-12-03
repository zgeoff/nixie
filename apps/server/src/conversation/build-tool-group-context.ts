import type { ToolGroupContext } from '@heynixie/tools/groups';

export interface ToolGroupConfig {
  readonly owner: { readonly name: string };
  readonly mcp?:
    | { readonly servers: Readonly<Record<string, { readonly description?: string | undefined }>> }
    | undefined;
}

// What the search hint of a deferred tool reads: the owner's name, and each MCP server's
// description from the config.
export function buildToolGroupContext(config: ToolGroupConfig): ToolGroupContext {
  return {
    ownerName: config.owner.name,
    serverDescriptions: Object.fromEntries(
      Object.entries(config.mcp?.servers ?? {}).flatMap(([serverID, server]) =>
        server.description === undefined ? [] : [[serverID, server.description]],
      ),
    ),
  };
}

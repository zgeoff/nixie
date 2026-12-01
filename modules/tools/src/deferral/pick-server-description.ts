import type { ToolGroupContext } from './types';

// The config's one-line description of an MCP server, or null when it gave none. The lookup skips
// a name that every object inherits, such as `constructor`, which a server ID may be.
export function pickServerDescription(context: ToolGroupContext, serverID: string): string | null {
  return Object.hasOwn(context.serverDescriptions, serverID)
    ? (context.serverDescriptions[serverID] ?? null)
    : null;
}

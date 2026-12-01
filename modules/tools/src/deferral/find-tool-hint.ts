import { findServerOfTool } from './find-server-of-tool';
import { findToolGroup } from './find-tool-group';
import type { ToolGroupContext } from './types';

// The words that a search for the tool's group matches, or null for a tool that sits in no group
// and for an MCP tool whose server has no description.
export function findToolHint(
  name: string,
  serverIDs: readonly string[],
  context: ToolGroupContext,
): string | null {
  const serverID = findServerOfTool(name, serverIDs);

  if (serverID !== null) {
    return context.serverDescriptions[serverID] ?? null;
  }

  return findToolGroup(name)?.buildText(context.ownerName) ?? null;
}

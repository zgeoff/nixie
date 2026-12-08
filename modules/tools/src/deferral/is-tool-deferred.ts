import type { ToolRegistry } from '../types';

// A tool that a connected MCP server exposes stays deferred, even under the name of a loaded tool.
export function isToolDeferred(
  name: string,
  registry: Pick<ToolRegistry, 'isOwnTool' | 'findTool'>,
): boolean {
  return !registry.isOwnTool(name) || registry.findTool(name)?.definition.loaded !== true;
}

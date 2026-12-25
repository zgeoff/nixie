import type { JsonObject } from '@heynixie/kernel';
import type { ToolSpec } from '../../types.ts';

// A tool as a record keeps it, whole, so each request sends the same form.
export function toStoredTool(tool: ToolSpec): JsonObject {
  const catalog = tool.catalog;

  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(catalog === undefined
      ? {}
      : { catalog: { text: catalog.text, names: [...catalog.names] } }),
  };
}

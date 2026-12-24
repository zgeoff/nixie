import type { JsonObject } from '@heynixie/kernel';
import type { ToolSpec } from '../../types.ts';

// A tool as a record keeps it, whole, so each request sends the same form.
export function toStoredTool(tool: ToolSpec): JsonObject {
  return { name: tool.name, description: tool.description, inputSchema: tool.inputSchema };
}

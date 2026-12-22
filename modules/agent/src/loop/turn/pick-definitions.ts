import type { JsonValue } from '@heynixie/kernel';
import type { ToolSpec } from '../../types.ts';
import { isJsonObject } from './to-json-object.ts';
import type { Definitions, Opened } from './types.ts';

// The prompt and tools that an opening keeps, or null when it would not open.
export function pickDefinitions(opened: Opened | undefined): Definitions | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const system = opened.payload['system'];
  const tools = opened.payload['tools'];

  if (typeof system !== 'string' || !Array.isArray(tools)) {
    return null;
  }

  const specs = tools.flatMap((tool: JsonValue) => pickToolSpec(tool));

  return specs.length === tools.length ? { system, tools: specs } : null;
}

function pickToolSpec(tool: JsonValue): ToolSpec[] {
  return isJsonObject(tool) &&
    typeof tool['name'] === 'string' &&
    typeof tool['description'] === 'string' &&
    isJsonObject(tool['inputSchema'])
    ? [
        {
          name: tool['name'],
          description: tool['description'],
          inputSchema: tool['inputSchema'],
        },
      ]
    : [];
}

import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedReply } from './types.ts';

// A search that finds a tool of a connected server, and then a call of it.
export function buildServerToolReplies(
  call: NonNullable<z.output<typeof controlRoutes.addReply.input>['serverTool']>,
): ScriptedReply[] {
  const name = `${call.server}_${call.tool}`;

  return [
    { toolUse: { name: 'tool_search', input: { query: name, limit: 1 } } },
    { toolUse: { name, input: call.input ?? {} } },
  ];
}

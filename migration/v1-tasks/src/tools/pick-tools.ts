import type { ToolOptions } from '../types';
import { pickTool } from './pick-tool';
import { toToolName } from './to-tool-name';

type PickedTools =
  | { readonly kind: 'operations'; readonly operations: readonly string[] }
  | { readonly kind: 'unknown'; readonly unknown: readonly string[] };

// v1 gave every task the first 3, as task.list, task.message and task.report. A v2 task gets its own
// message tool and can't hold the tasks tools, and its list of skills brings the tool that reads them, so
// all of these carry over to nothing.
const V1_BASE_TOOLS = new Set(['task_list', 'task_message', 'task_report', 'skill_read']);

// v1's tools for a definition that lists none, past the base tools.
const V1_DEFAULT_TOOLS = new Set(['time_now']);

// The operations of the v2 tools that match a definition's list. A definition that lists no tools gets the
// ones that match v1's default set, and no others.
export function pickTools(
  listed: readonly string[] | undefined,
  options: ToolOptions,
): PickedTools {
  if (listed === undefined) {
    const usual = (options.taskTools ?? []).filter((tool) => V1_DEFAULT_TOOLS.has(tool.name));

    return { kind: 'operations', operations: usual.map((tool) => tool.operation) };
  }

  const pairs = listed
    .filter((v1Name) => !V1_BASE_TOOLS.has(toToolName(v1Name)))
    .map((v1Name) => ({ v1Name, tool: pickTool(v1Name, options) }));

  const unknown = pairs.filter((pair) => pair.tool === null).map((pair) => pair.v1Name);

  return unknown.length > 0
    ? { kind: 'unknown', unknown }
    : {
        kind: 'operations',
        operations: [...new Set(pairs.flatMap((pair) => pair.tool?.operation ?? []))],
      };
}

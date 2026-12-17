import type { V1ToolNames } from '@heynixie/v1-rules';

export interface TaskTool {
  readonly name: string;
  readonly operation: string;
}

// The v2 task tool of each v1 tool that v2 renamed, by its v1 name and by the name v1's SDK gave it,
// with underscores for dots. A v1 tool that v2 dropped, or whose operation no task may hold, gets no
// tool, so the tasks importer refuses a schedule that lists it, and no grant grows.
export function collectToolRenames(
  v1ToolNames: V1ToolNames,
  taskTools: readonly TaskTool[],
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(v1ToolNames).flatMap(([v1Name, entry]) => {
      if (entry.kind !== 'renamed') {
        return [];
      }

      const tool = taskTools.find((candidate) => candidate.operation === entry.operation);

      return tool === undefined
        ? []
        : [
            [v1Name, tool.name],
            [v1Name.replaceAll('.', '_'), tool.name],
          ];
    }),
  );
}

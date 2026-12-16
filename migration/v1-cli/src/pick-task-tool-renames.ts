import type { V1ToolNames } from '@heynixie/nixie';

// The v2 tool name of each v1 tool this release renamed, by its v1 name, for a task's tool list.
export function pickTaskToolRenames(v1ToolNames: V1ToolNames): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(v1ToolNames).flatMap(([v1Name, entry]) =>
      entry.kind === 'renamed' ? [[v1Name, entry.operation.replaceAll('.', '_')]] : [],
    ),
  );
}

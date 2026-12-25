import type { ToolSpec } from '../../types.ts';

// The tool as a model reads it, with what it can call at the end of its description.
export function foldCatalog(tool: ToolSpec): ToolSpec {
  const { catalog, ...spec } = tool;

  return catalog === undefined
    ? spec
    : { ...spec, description: `${spec.description}\n\n${catalog.text}` };
}

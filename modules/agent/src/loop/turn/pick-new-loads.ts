import type { ToolSpec } from '../../types.ts';

// The loads whose names the request doesn't hold yet, each name once. A tool keeps its first form for as
// long as its transcript lasts, because a provider reads a changed form as another request.
export function pickNewLoads(
  loads: readonly ToolSpec[],
  held: ReadonlySet<string>,
): readonly ToolSpec[] {
  return loads.filter(
    (tool, index) =>
      !held.has(tool.name) && loads.findIndex((other) => other.name === tool.name) === index,
  );
}

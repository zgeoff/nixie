export interface NamedTool {
  readonly name: string;
  readonly operation: string;

  // The operations that come with the tool, which no model names.
  readonly covers?: readonly string[];
}

// The operations of the named tools, with those each covers, or null when a name is no offered tool.
export function pickToolOperations(
  names: readonly string[],
  offered: readonly NamedTool[],
): readonly string[] | null {
  const named = names.map((name) => offered.filter((tool) => tool.name === name));

  if (named.some((tools) => tools.length === 0)) {
    return null;
  }

  const operations = new Set<string>();

  for (const tool of named.flat()) {
    operations.add(tool.operation);

    for (const covered of tool.covers ?? []) {
      operations.add(covered);
    }
  }

  return [...operations];
}

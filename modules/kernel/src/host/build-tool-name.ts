// Today's tool names map dots and hyphens to underscores, and the model has learned them. An
// operation whose name maps to a different tool name today carries that name as its alias.
export function buildToolName(operation: string, alias: string | undefined): string {
  return alias ?? operation.replaceAll(/[.-]/gu, '_');
}

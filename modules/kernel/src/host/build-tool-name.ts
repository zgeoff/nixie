// A look for one tool names every operation of the host again.
const toolNames = new Map<string, string>();

const maxToolNames = 4096;

// Today's tool names map dots and hyphens to underscores, and the model has learned them. An
// operation whose name maps to a different tool name today carries that name as its alias.
export function buildToolName(operation: string, alias: string | undefined): string {
  if (alias !== undefined) {
    return alias;
  }

  const known = toolNames.get(operation);

  if (known !== undefined) {
    return known;
  }

  const toolName = operation.replaceAll(/[.-]/gu, '_');

  if (toolNames.size < maxToolNames) {
    toolNames.set(operation, toolName);
  }

  return toolName;
}

import { buildToolName } from './build-tool-name.ts';

export interface NamedOperation {
  readonly operation: string;
  readonly toolName: string | undefined;
}

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/u;

// Checks the operations one capability reaches: two operations that one tool name would call, or a
// tool name a model provider refuses, fail the capability, so the model never sees a tool that
// runs the wrong operation.
export function collectToolNameIssues(operations: readonly NamedOperation[]): readonly string[] {
  const byName = new Map<string, string[]>();

  for (const named of operations) {
    const toolName = buildToolName(named.operation, named.toolName);
    const holders = byName.get(toolName) ?? [];

    byName.set(toolName, [...holders, named.operation]);
  }

  const issues: string[] = [];

  for (const [toolName, holders] of byName) {
    const named = holders.join(' and ');

    if (!TOOL_NAME.test(toolName)) {
      issues.push(
        `the tool name ${toolName} of ${named} must be lowercase letters, digits and underscores, starting with a letter, at most 64 long`,
      );
    }

    if (holders.length > 1) {
      issues.push(
        `${named} share the tool name ${toolName}; give one of them a toolName of its own`,
      );
    }
  }

  return issues;
}

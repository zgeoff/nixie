import type { AgentsOptions, PermittedTool } from '../types.ts';

// Whether the tool reaches the shared memory, itself or through what comes with it.
export function isMemoryTool(
  tool: Pick<PermittedTool, 'operation' | 'covers'>,
  memoryOperations: AgentsOptions['memoryOperations'],
): boolean {
  return [tool.operation, ...(tool.covers ?? [])].some((operation) =>
    memoryOperations.includes(operation),
  );
}

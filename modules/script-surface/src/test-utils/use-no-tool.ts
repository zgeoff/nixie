import type { ToolOutcome, ToolUse } from '@heynixie/agent';

// A regular tool that nixie doesn't have.
export function useNoTool(use: ToolUse): Promise<ToolOutcome> {
  return Promise.resolve({
    kind: 'invalid',
    text: `the regular ${use.name}`,
    isError: true,
    sources: [],
    isPrivate: false,
  });
}

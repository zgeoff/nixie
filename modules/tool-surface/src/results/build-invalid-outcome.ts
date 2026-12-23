import type { ToolOutcome } from '@heynixie/agent';

// A tool use that nixie refused before anything acted.
export function buildInvalidOutcome(text: string): ToolOutcome {
  return { kind: 'invalid', text, isError: true, sources: [], isPrivate: false };
}

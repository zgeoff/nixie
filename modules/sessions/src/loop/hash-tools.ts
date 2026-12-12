import { serializeInput } from '@heynixie/models';
import type { ToolDeclaration } from '@heynixie/wire/loop';
import { hashText } from './hash-text';

// The hash leaves each tool's deferred flag out, so an opening that loads a tool the transcript
// before it deferred keeps the hash, and a step reopens no transcript for a flag alone.
export function hashTools(tools: readonly ToolDeclaration[]): string {
  return hashText(serializeInput(tools.map((tool) => toHashedTool(tool))));
}

function toHashedTool(tool: ToolDeclaration): Omit<ToolDeclaration, 'isDeferred'> {
  const { isDeferred: _, ...declared } = tool;

  return declared;
}

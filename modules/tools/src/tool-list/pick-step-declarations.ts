import type { ToolDeclaration } from '@heynixie/wire/loop';
import { toSDKToolName } from '../tool-name/to-sdk-tool-name';

// A tool of the step's list under nixie's own name, and whether nixie defers it.
export interface ListedDeclaration {
  readonly declaration: ToolDeclaration;
  readonly isDeferred: boolean;
}

// The loop step's tool list under the names the model reads. A search declaration turns search on:
// each deferred tool holds the flag, and the search tool, never deferred, comes last, because the
// Messages API refuses a deferred tool that holds its cache breakpoint on the last tool.
export function pickStepDeclarations(
  listed: readonly ListedDeclaration[],
  search: ToolDeclaration | null,
): ToolDeclaration[] {
  const declarations = listed.map((tool) => ({
    ...tool.declaration,
    name: toSDKToolName(tool.declaration.name),
    ...(search !== null && tool.isDeferred ? { isDeferred: true as const } : {}),
  }));

  return search === null
    ? declarations
    : [...declarations, { ...search, name: toSDKToolName(search.name) }];
}

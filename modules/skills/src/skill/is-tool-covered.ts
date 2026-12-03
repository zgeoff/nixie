import { findRenamedToolName, toSDKToolName } from '@heynixie/tools/names';

// An entry names a tool exactly, by its nixie name or its SDK name. An entry that names a renamed
// tool by its old name covers the tool under its new name.
export function isToolCovered(coveredTools: readonly string[], tool: string): boolean {
  const names = new Set([tool, toSDKToolName(tool)]);

  return coveredTools.some(
    (entry) => names.has(entry) || names.has(findRenamedToolName(entry) ?? ''),
  );
}

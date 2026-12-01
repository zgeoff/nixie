import { collectHeldToolNames } from '@heynixie/tools/names';

// A tools entry names a tool as a task definition's list does: by nixie's own name, by the SDK name
// the model sees, or as `<server>.*` for every tool of a configured server.
export function isSkillForTool(
  entries: readonly string[],
  tool: string,
  serverIDs: readonly string[],
): boolean {
  return collectHeldToolNames(entries, [tool], serverIDs).held.includes(tool);
}

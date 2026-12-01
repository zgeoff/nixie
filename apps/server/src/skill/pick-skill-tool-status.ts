import type { SkillToolStatus } from '@heynixie/skills';
import type { ToolRegistry } from '@heynixie/tools/definition';
import { collectHeldToolNames, toSDKToolName } from '@heynixie/tools/names';

// A name under a configured server that has no tool in the registry yet stays unlisted, because the
// server's tools may still appear.
export function pickSkillToolStatus(
  name: string,
  registry: Pick<ToolRegistry, 'toolNames' | 'serverIDs'>,
): SkillToolStatus {
  const toolNames = registry.toolNames;

  if (collectHeldToolNames([name], toolNames, registry.serverIDs).unknown.length === 0) {
    return 'known';
  }

  const isUnlisted = registry.serverIDs.some(
    (serverID) =>
      (name.startsWith(`${serverID}.`) || name.startsWith(toSDKToolName(`${serverID}.`))) &&
      !toolNames.some((tool) => tool.startsWith(`${serverID}.`)),
  );

  return isUnlisted ? 'unlisted' : 'unknown';
}

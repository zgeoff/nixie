import { OWN_TOOL_NAMES } from '@heynixie/agent';
import type { SurfaceStep } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import { readTools } from '../list/read-tools.ts';
import type { OfferedTool, ToolParts } from '../types.ts';

// The offered tools without any that takes the name of one that comes with the thread. A call of that
// name never reaches its operation, and a model can't tell two names apart by case.
export async function readRegular(
  parts: ToolParts,
  step: SurfaceStep,
  wired: WiredRead,
): Promise<readonly OfferedTool[]> {
  const offered = await readTools(parts.startsLoaded, step, wired);

  return offered.filter((tool) => !OWN_TOOL_NAMES.has(tool.listing.toolName.toLowerCase()));
}

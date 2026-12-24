import { OWN_TOOL_NAMES } from '@heynixie/agent';
import type { ToolStep } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import { readOffered } from '../list/read-offered.ts';
import type { OfferedTool } from '../list/read-offered.ts';
import type { SurfaceParts } from '../types.ts';

// The offered tools without any that takes the name of one that comes with the thread. A call of that
// name never reaches its operation, and a model can't tell two names apart by case.
export async function readRegular(
  parts: SurfaceParts,
  step: ToolStep,
  wired: WiredRead,
): Promise<readonly OfferedTool[]> {
  const offered = await readOffered(parts, step, wired);

  return offered.filter((tool) => !OWN_TOOL_NAMES.has(tool.listing.toolName.toLowerCase()));
}

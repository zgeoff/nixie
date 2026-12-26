import { OWN_TOOL_NAMES } from '@heynixie/agent';
import type { OfferedOperation, SurfaceStep } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';

// The offered tools without any that takes the name of one that comes with the thread. A call of that
// name never reaches its operation, and a model can't tell two names apart by case.
export async function readRegular(
  step: SurfaceStep,
  wired: WiredRead,
): Promise<readonly OfferedOperation[]> {
  const offered = await step.readOffered(wired);

  return offered.filter((tool) => !OWN_TOOL_NAMES.has(tool.listing.toolName.toLowerCase()));
}

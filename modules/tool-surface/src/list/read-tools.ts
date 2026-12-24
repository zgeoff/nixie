import type { SurfaceStep } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { OfferedTool, ToolSurfaceOptions } from '../types.ts';

// The tools to offer a thread now, by name. A tool that takes a trigger never starts loaded, because its
// form changes as triggers come and go.
export async function readTools(
  startsLoaded: ToolSurfaceOptions['startsLoaded'],
  step: Pick<SurfaceStep, 'readOffered'>,
  wired: WiredRead,
): Promise<readonly OfferedTool[]> {
  const offered = await step.readOffered(wired);

  return offered.map((one) => ({
    listing: one.listing,
    startsLoaded:
      startsLoaded === 'all' ? !one.takesTrigger : startsLoaded.includes(one.listing.operation),
  }));
}

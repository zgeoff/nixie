import type { DirectResult } from '@heynixie/tools/definition';
import type { ComputerToolOptions } from './computer-tool-options';
import { refuseComputer } from './run-computer-call';

// The refusal for a capture that shows a page of a site that a deny rule of the call's snapshot
// covers, or null. The page can change between the read of its address and the capture, so the
// capture's own address is checked. A window that is no web page passes.
export async function refuseBlockedCapture(
  options: Pick<ComputerToolOptions, 'makeBlockedPlaceFinder'>,
  callSequence: number,
  url: string | null,
): Promise<DirectResult | null> {
  if (url === null || options.makeBlockedPlaceFinder === undefined) {
    return null;
  }

  const ruleID = await options.makeBlockedPlaceFinder(callSequence)(url);

  return ruleID === null
    ? null
    : refuseComputer(
        'PAGE_CHANGED',
        `the page now shows a site that the rule ${ruleID} denies, so nothing of it was returned`,
      );
}

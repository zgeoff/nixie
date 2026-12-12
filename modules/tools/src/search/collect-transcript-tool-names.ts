import { toSDKToolName } from '../tool-name/to-sdk-tool-name';
import { toolSearchName } from './constants';
import type { StepToolSearch } from './types';

// The tools a loop step's call may name, by nixie's own names. With tool search on, those are the
// live tools the transcript's opening holds, and the search tool, so a tool that registers after
// the opening stays out until a new opening lists it.
export function collectTranscriptToolNames(
  liveNames: readonly string[],
  search: StepToolSearch | undefined,
): string[] {
  if (search === undefined) {
    return [...liveNames];
  }

  return [
    ...liveNames.filter((name) => search.listed.includes(toSDKToolName(name))),
    toolSearchName,
  ];
}

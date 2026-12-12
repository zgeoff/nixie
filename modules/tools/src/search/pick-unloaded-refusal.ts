import { toSDKToolName } from '../tool-name/to-sdk-tool-name';
import { toolSearchName } from './constants';
import type { StepToolSearch } from './types';

// The error a call gets when it names a deferred tool that no earlier result of the transcript
// loaded, or null for a call that may run. A model API takes such a call, so nixie refuses it.
export function pickUnloadedRefusal(
  modelName: string,
  search: Pick<StepToolSearch, 'deferred' | 'loaded'> | undefined,
): string | null {
  if (
    search === undefined ||
    !search.deferred.includes(modelName) ||
    search.loaded.includes(modelName)
  ) {
    return null;
  }

  const searchName = toSDKToolName(toolSearchName);

  return (
    `${modelName} is a deferred tool that no search has loaded, so it did not run. ` +
    `Call ${searchName} to load it, then call it again.`
  );
}

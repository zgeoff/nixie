import type { DeferredToolGroup } from '@heynixie/prompts';
import type { ConversationRun } from '../types';
import { isLoopToolSearch } from '../utils/is-loop-tool-search';

export function readDeferredTools(
  run: Pick<ConversationRun, 'profile' | 'readToolGroups'>,
): Promise<readonly DeferredToolGroup[] | undefined> {
  if (!isLoopToolSearch(run.profile)) {
    return Promise.resolve(undefined);
  }

  return run.readToolGroups?.() ?? Promise.resolve(undefined);
}

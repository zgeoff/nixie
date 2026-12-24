import { openTestProcess } from '@heynixie/script-replay/test-utils';
import type { NixieScripts } from '../../start/types.ts';
import type { NixieRuntime } from '../../types.ts';

// Replays each script with the real engine, in the story's own process.
export async function openStoryScripts(runtime: NixieRuntime): Promise<NixieScripts> {
  const process = await openTestProcess();

  return { runtime, process };
}

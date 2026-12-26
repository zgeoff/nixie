import { pickUsedFunctions } from '../check/pick-used-functions.ts';
import type { ScriptProcess } from '../types.ts';
import { openTestReplay } from './open-test-replay.ts';

// Reads and replays each script in the test's own process, whatever the sandbox does.
export async function openTestProcess(): Promise<ScriptProcess> {
  const replay = await openTestReplay();

  return {
    image: 'scripts:1',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 256 },
    readFunctions: (code) => Promise.resolve(pickUsedFunctions(code)),
    start: () => Promise.resolve(),
    replay,
    answer: () => Promise.resolve(new Response(null, { status: 204 })),
  };
}

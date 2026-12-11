import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeLoopGuestBundle } from '@heynixie/server/test-utils';

// Writes the loop guest's bundle into a folder that the stack removes, and returns its entry file.
export async function writeVerifyLoopBundle(stack: AsyncDisposableStack): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-verify-loop-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const bundle = await writeLoopGuestBundle(directory);

  return bundle.NIXIE_TEST_LOOP_BUNDLE;
}

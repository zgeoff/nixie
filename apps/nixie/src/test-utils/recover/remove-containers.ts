import { run } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';

const REMOVAL_WAIT_MS = 5000;

// Removes the containers a test made. One that is gone, or that a killed nixie had begun to remove,
// is no error. Any other failure throws, so no container stays behind unnoticed.
export async function removeContainers(
  names: readonly string[],
  dockerPath = 'docker',
  timeoutMs: number = REMOVAL_WAIT_MS,
): Promise<void> {
  await Promise.all(
    names.map(async (name) => {
      const removed = await run([dockerPath, 'rm', '--force', name], { timeoutMs });

      invariant(
        removed.exitCode === 0 ||
          /no such container|removal of container \S+ is already in progress/iu.test(
            removed.stderr,
          ),
        `docker rm left ${name}: ${removed.stderr}`,
      );
    }),
  );
}

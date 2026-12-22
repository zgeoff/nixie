import { startDockerRuntime } from '@heynixie/sandbox-docker';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';

// Starts to remove each container that a stopped nixie left, and returns the wait for its end. The
// store can go meanwhile. It notes a sandbox before its container is made and until it is gone, so
// the notes name every container of this nixie and no other's.
export function removeNixieContainers(dataPath: string): () => Promise<void> {
  const ids = readTableRows(dataPath, 'sandboxes_sandboxes').map((row) =>
    String(row['sandbox_id']),
  );

  if (ids.length === 0) {
    return () => Promise.resolve();
  }

  // `down` kills the harness's process group when it takes longer than 5 seconds, so a removal in a
  // group of its own ends even when Docker is slow.
  const removal = Bun.spawn([process.execPath, import.meta.path, ...ids], {
    detached: true,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
  });

  return async () => {
    const exitCode = await removal.exited;

    invariant(exitCode === 0, `Docker did not remove every container of ${ids.join(', ')}`);
  };
}

if (import.meta.main) {
  // no sandbox starts here, so nothing runs the relay
  const docker = startDockerRuntime({ dockerPath: 'docker', relayScript: '' });

  await Promise.all(process.argv.slice(2).map((id) => docker.destroy(id)));
}

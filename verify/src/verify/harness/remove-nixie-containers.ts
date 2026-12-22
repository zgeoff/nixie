import { startDockerRuntime } from '@heynixie/sandbox-docker';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';

// Removes each container that a stopped nixie left. Its store notes a sandbox before the container
// is made and until it is gone, so the notes name every container of this nixie and no other's.
export async function removeNixieContainers(dataPath: string): Promise<void> {
  // no sandbox starts here, so nothing runs the relay
  const docker = startDockerRuntime({ dockerPath: 'docker', relayScript: '' });

  await Promise.all(
    readTableRows(dataPath, 'sandboxes_sandboxes').map((row) =>
      docker.destroy(String(row['sandbox_id'])),
    ),
  );
}

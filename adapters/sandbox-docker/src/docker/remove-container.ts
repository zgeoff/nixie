import { runDocker } from './run-docker.ts';

export async function removeContainer(dockerPath: string, name: string): Promise<void> {
  const outcome = await runDocker(dockerPath, ['rm', '--force', '--volumes', name]);

  if (outcome.code === 0 || outcome.stderr.includes('No such container')) {
    return;
  }

  // Another rm of the same container, such as a claim's beside a run's own destroy, got there
  // first: the container is going, so wait until it is gone.
  if (outcome.stderr.includes('is already in progress')) {
    await waitUntilRemoved(dockerPath, name);

    return;
  }

  throw new Error(`docker rm of ${name} failed: ${outcome.stderr.trim()}`);
}

const REMOVAL_CHECKS = 100;
const REMOVAL_CHECK_EVERY_MS = 100;

async function waitUntilRemoved(dockerPath: string, name: string): Promise<void> {
  for (let check = 0; check < REMOVAL_CHECKS; check += 1) {
    const inspected = await runDocker(dockerPath, ['inspect', '--format', '{{.Id}}', name]);

    // docker 29 answers an inspect of a missing container with "no such object", in lower case
    if (inspected.code !== 0 && inspected.stderr.toLowerCase().includes('no such')) {
      return;
    }

    await Bun.sleep(REMOVAL_CHECK_EVERY_MS);
  }

  throw new Error(`docker rm of ${name} was still in progress after another rm began`);
}

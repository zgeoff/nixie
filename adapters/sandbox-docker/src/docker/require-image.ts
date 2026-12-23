import { askDocker } from './run-docker.ts';

const pulls = new Map<string, Promise<void>>();

// A local image is used as it is. Otherwise one pull runs per docker CLI and image in this process,
// and every caller waits on it, so parallel tests never pull twice. A failed pull fails every later
// caller with the same error and starts no new pull.
export function requireImage(dockerPath: string, image: string): Promise<void> {
  const key = `${dockerPath}\n${image}`;
  const known = pulls.get(key);

  if (known !== undefined) {
    return known;
  }

  const pull = pullMissingImage(dockerPath, image);

  pulls.set(key, pull);

  return pull;
}

async function pullMissingImage(dockerPath: string, image: string): Promise<void> {
  const isHeld = await probeImage(dockerPath, image);

  if (isHeld) {
    return;
  }

  const pulled = await askDocker(dockerPath, ['pull', '--quiet', image]);

  if (pulled.code !== 0) {
    throw new Error(
      `the test image ${image} is not on this host, and docker pull failed: ${pulled.stderr.trim()}. Pull it once with docker pull ${image}, or wait until the registry allows pulls again, then rerun the tests`,
    );
  }
}

// Settles once the host holds the image, also one that a person pulled after a pull here failed.
export async function takeImage(dockerPath: string, image: string): Promise<void> {
  const isHeld = await probeImage(dockerPath, image);

  if (isHeld) {
    pulls.set(`${dockerPath}\n${image}`, Promise.resolve());

    return;
  }

  await requireImage(dockerPath, image);
}

async function probeImage(dockerPath: string, image: string): Promise<boolean> {
  const inspected = await askDocker(dockerPath, ['image', 'inspect', '--format', '{{.Id}}', image]);

  return inspected.code === 0;
}

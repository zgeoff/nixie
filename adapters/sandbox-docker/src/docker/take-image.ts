import { probeImage } from './probe-image.ts';
import { requireDocker } from './run-docker.ts';

// Settles once the host holds the image. Each take asks and pulls anew, so one that failed can be
// tried again, and an abort ends the pull.
export async function takeImage(
  dockerPath: string,
  image: string,
  signal: AbortSignal,
): Promise<void> {
  const isHeld = await probeImage(dockerPath, image, signal);

  if (!isHeld) {
    await requireDocker(dockerPath, `pull of ${image}`, ['pull', '--quiet', image], signal);
  }
}

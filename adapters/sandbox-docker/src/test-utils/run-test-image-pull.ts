import { probeImage } from '../docker/probe-image.ts';
import { runDocker } from '../docker/run-docker.ts';

// Google's cache of Docker Hub can fail a pull for a while, such as when it answers that a layer of
// the pinned digest is not found, and serve it on a later pull. So one failed pull, even one with
// no daemon answering, fails no CI job.
export async function runTestImagePull(
  dockerPath: string,
  image: string,
  waitsMs: readonly number[],
  sleep: (durationMs: number) => Promise<void>,
): Promise<void> {
  const isHeld = await probeImage(dockerPath, image);

  if (isHeld) {
    return;
  }

  const failures: string[] = [];

  for (const waitMs of [0, ...waitsMs]) {
    if (waitMs > 0) {
      console.error(`docker pull ${image} failed, so it pulls again in ${String(waitMs)} ms`);

      await sleep(waitMs);
    }

    const pulled = await runDocker(dockerPath, ['pull', '--quiet', image]);

    if (pulled.code === 0) {
      return;
    }

    failures.push(pulled.stderr.trim());
  }

  throw new Error(
    `docker pull ${image} failed ${String(failures.length)} times: ${failures.join(' | ')}. Pull it once with docker pull ${image}, or wait until the registry allows pulls again, then rerun the job`,
  );
}

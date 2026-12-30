import type { Clock } from '@zgeoff/std';
import { runDocker } from '../docker/run-docker.ts';

// Google's cache of Docker Hub can fail a pull for a while, such as when it answers that a layer of
// the pinned digest is not found, and serve it on a later pull. So one failed pull, or a daemon
// that doesn't answer yet, fails no CI job.
export async function runTestImagePull(
  dockerPath: string,
  image: string,
  waitsMs: readonly number[],
  clock: Pick<Clock, 'sleep'>,
): Promise<void> {
  const inspected = await runDocker(dockerPath, ['image', 'inspect', '--format', '{{.Id}}', image]);

  if (inspected.code === 0) {
    return;
  }

  const failures: string[] = [];

  for (const waitMs of [0, ...waitsMs]) {
    if (waitMs > 0) {
      console.error(
        `docker pull ${image} failed: ${failures.at(-1) ?? ''}. It pulls again in ${String(waitMs)} ms`,
      );

      await clock.sleep(waitMs);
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

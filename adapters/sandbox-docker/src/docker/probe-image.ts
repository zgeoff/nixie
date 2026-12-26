import { askDocker } from './run-docker.ts';

export async function probeImage(
  dockerPath: string,
  image: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const inspected = await askDocker(
    dockerPath,
    ['image', 'inspect', '--format', '{{.Id}}', image],
    signal,
  );

  return inspected.code === 0;
}

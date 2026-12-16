export interface DockerOutcome {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

// Runs one docker command to its end and reports how it ended; the caller decides what a failure
// means.
export async function runDocker(
  dockerPath: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<DockerOutcome> {
  const child = Bun.spawn([dockerPath, ...args], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    ...(signal === undefined ? {} : { signal }),
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { code, stdout, stderr };
}

class DockerError extends Error {
  readonly stderr: string;

  constructor(action: string, outcome: DockerOutcome) {
    super(`docker ${action} failed with exit ${String(outcome.code)}: ${outcome.stderr.trim()}`);

    this.name = 'DockerError';
    this.stderr = outcome.stderr;
  }
}

export async function requireDocker(
  dockerPath: string,
  action: string,
  args: readonly string[],
): Promise<string> {
  const outcome = await runDocker(dockerPath, args);

  if (outcome.code !== 0) {
    throw new DockerError(action, outcome);
  }

  return outcome.stdout.trim();
}

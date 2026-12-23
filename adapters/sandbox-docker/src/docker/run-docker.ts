import { HostSilentError } from '@heynixie/sandbox';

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
    ...(signal === undefined ? {} : { signal, killSignal: 'SIGKILL' }),
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { code, stdout, stderr };
}

// What the CLI says when no daemon answers it.
export const NO_DAEMON =
  /(?:cannot|failed to) connect to the docker|error during connect|docker daemon is not running/iu;

// Runs one docker command that needs the daemon. It throws when no daemon answers, or the signal
// aborts, and the caller decides what another failure means.
export async function askDocker(
  dockerPath: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<DockerOutcome> {
  signal?.throwIfAborted();

  const outcome = await runDocker(dockerPath, args, signal);

  signal?.throwIfAborted();

  if (outcome.code !== 0 && NO_DAEMON.test(outcome.stderr)) {
    throw new HostSilentError(`no docker daemon answers: ${outcome.stderr.trim()}`);
  }

  return outcome;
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
  signal?: AbortSignal,
): Promise<string> {
  const outcome = await askDocker(dockerPath, args, signal);

  if (outcome.code !== 0) {
    throw new DockerError(action, outcome);
  }

  return outcome.stdout.trim();
}

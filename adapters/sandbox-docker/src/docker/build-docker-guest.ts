import type { ExecResult, Guest } from '@heynixie/sandbox';
import { HostSilentError, buildGuestFiles, runCommand, startExecStream } from '@heynixie/sandbox';
import { NO_DAEMON, runDocker } from './run-docker.ts';
import type { DockerExecTarget } from './start-docker-exec.ts';
import { startDockerExec } from './start-docker-exec.ts';

export function buildDockerGuest(target: DockerExecTarget): Guest {
  return {
    exec: async (command, signal) => {
      const result = await runCommand(startDockerExec(target, command), command.stdin, signal);

      await requireDaemon(target, result, signal);

      return result;
    },
    spawn: (command) =>
      Promise.resolve(startExecStream(startDockerExec(target, command), command.maxMessageBytes)),
    ...buildGuestFiles({
      startProcess: (command) => Promise.resolve(startDockerExec(target, command)),
    }),
  };
}

const DAEMON_LIMIT_MS = 5000;

// The docker CLI ends like a failed command when no daemon answers it. A guest can print the same
// words, so the daemon is asked, for a limited time.
async function requireDaemon(
  target: DockerExecTarget,
  result: ExecResult,
  signal: AbortSignal | undefined,
): Promise<void> {
  const stderr = new TextDecoder().decode(result.stderr.bytes);

  if (result.code === 0 || !NO_DAEMON.test(stderr)) {
    return;
  }

  const limit = AbortSignal.timeout(DAEMON_LIMIT_MS);
  const ended = signal === undefined ? limit : AbortSignal.any([signal, limit]);

  const answered = await runDocker(
    target.dockerPath,
    ['version', '--format', '{{.Server.Version}}'],
    ended,
  );

  signal?.throwIfAborted();

  if (answered.code !== 0) {
    throw new HostSilentError(`no docker daemon answers: ${stderr.trim()}`);
  }
}

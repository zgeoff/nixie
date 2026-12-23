import type { ExecResult, Guest } from '@heynixie/sandbox';
import { buildGuestFiles, runCommand, startExecStream } from '@heynixie/sandbox';
import { NO_DAEMON, askDocker } from './run-docker.ts';
import type { DockerExecTarget } from './start-docker-exec.ts';
import { startDockerExec } from './start-docker-exec.ts';

export function buildDockerGuest(target: DockerExecTarget): Guest {
  return {
    exec: async (command, signal) => {
      const result = await runCommand(startDockerExec(target, command), command.stdin, signal);

      await requireDaemon(target, result);

      return result;
    },
    spawn: (command) =>
      Promise.resolve(startExecStream(startDockerExec(target, command), command.maxMessageBytes)),
    ...buildGuestFiles({
      startProcess: (command) => Promise.resolve(startDockerExec(target, command)),
    }),
  };
}

// The docker CLI ends like a failed command when no daemon answers it. A guest can print the same
// words, so the daemon is asked.
async function requireDaemon(target: DockerExecTarget, result: ExecResult): Promise<void> {
  if (result.code !== 0 && NO_DAEMON.test(new TextDecoder().decode(result.stderr.bytes))) {
    await askDocker(target.dockerPath, ['version', '--format', '{{.Server.Version}}']);
  }
}

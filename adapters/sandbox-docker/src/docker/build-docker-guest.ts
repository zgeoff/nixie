import type { Guest } from '@heynixie/sandbox';
import { buildGuestFiles, runCommand, startExecStream } from '@heynixie/sandbox';
import type { DockerExecTarget } from './start-docker-exec.ts';
import { startDockerExec } from './start-docker-exec.ts';

export function buildDockerGuest(target: DockerExecTarget): Guest {
  return {
    exec: (command, signal) => runCommand(startDockerExec(target, command), command.stdin, signal),
    spawn: (command) =>
      Promise.resolve(startExecStream(startDockerExec(target, command), command.maxMessageBytes)),
    ...buildGuestFiles({
      startProcess: (command) => Promise.resolve(startDockerExec(target, command)),
    }),
  };
}

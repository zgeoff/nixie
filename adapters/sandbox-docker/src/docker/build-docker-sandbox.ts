import type { Sandbox, SandboxSpec, ToolRoute } from '@heynixie/sandbox';
import { GUEST_TOOL_PORT, buildGuestFiles, runCommand, startExecStream } from '@heynixie/sandbox';
import type { DockerExecTarget } from './start-docker-exec.ts';
import { startDockerExec } from './start-docker-exec.ts';

export interface DockerSandboxContext {
  readonly target: DockerExecTarget;
  readonly id: string;
  readonly spec: SandboxSpec;
  readonly destroy: () => Promise<void>;
}

export function buildDockerSandbox(ctx: DockerSandboxContext): Sandbox {
  return {
    id: ctx.id,
    spec: ctx.spec,
    exec: (command, signal) =>
      runCommand(startDockerExec(ctx.target, command), command.stdin, signal),
    spawn: (command) =>
      Promise.resolve(
        startExecStream(startDockerExec(ctx.target, command), command.maxMessageBytes),
      ),
    ...buildGuestFiles({
      startProcess: (command) => Promise.resolve(startDockerExec(ctx.target, command)),
    }),
    toolRoute: () => Promise.resolve(pickToolRoute(ctx.spec)),
    destroy: ctx.destroy,
  };
}

function pickToolRoute(spec: SandboxSpec): ToolRoute | null {
  return spec.toolRoute ? { url: `http://127.0.0.1:${String(GUEST_TOOL_PORT)}` } : null;
}

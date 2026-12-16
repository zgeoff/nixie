import type { ExecSpec, ProcessIO, Sandbox, SandboxSpec } from '@heynixie/sandbox';
import { buildGuestFiles, runCommand, startExecStream } from '@heynixie/sandbox';
import type { RouteRegistry } from '../routing/build-route-registry.ts';
import type { ImpPort } from '../types.ts';
import { toProcessIO } from './to-process-io.ts';

export interface ImpSandboxContext {
  readonly port: ImpPort;
  readonly routes: RouteRegistry;
  readonly guestToolPort: number;
  readonly killGraceMs: number;
  readonly id: string;
  readonly spec: SandboxSpec;
}

export function buildImpSandbox(ctx: ImpSandboxContext): Sandbox {
  const destroying: { done: Promise<void> | null } = { done: null };

  return {
    id: ctx.id,
    spec: ctx.spec,
    exec: async (command, signal) => {
      const io = await startImpProcess(ctx, command);

      return runCommand(io, command.stdin, signal);
    },
    spawn: async (command) => {
      const io = await startImpProcess(ctx, command);

      return startExecStream(io, command.maxMessageBytes);
    },
    ...buildGuestFiles({ startProcess: (command) => startImpProcess(ctx, command) }),
    toolRoute: async () => {
      await ctx.routes.open(ctx.id, ctx.spec);

      return ctx.spec.toolRoute ? { url: `http://127.0.0.1:${String(ctx.guestToolPort)}` } : null;
    },
    destroy: () => {
      destroying.done ??= removeImpSandbox(ctx);

      return destroying.done;
    },
  };
}

// impd can end a forward, such as when it restarts, so each process opens the route again first.
async function startImpProcess(ctx: ImpSandboxContext, command: ExecSpec): Promise<ProcessIO> {
  await ctx.routes.open(ctx.id, ctx.spec);

  const exec = await ctx.port.openExec(ctx.id, command.argv, {
    env: command.env ?? {},
    ...(command.cwd === undefined ? {} : { cwd: command.cwd }),
    killGraceMs: ctx.killGraceMs,
  });

  try {
    await exec.started;
  } catch (error) {
    exec.close();
    throw error;
  }

  return toProcessIO(exec, ctx.killGraceMs);
}

async function removeImpSandbox(ctx: ImpSandboxContext): Promise<void> {
  await ctx.routes.close(ctx.id);
  await ctx.port.removeImp(ctx.id);
}

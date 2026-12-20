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

interface DestroyState {
  done: Promise<void> | null;
}

export function buildImpSandbox(ctx: ImpSandboxContext): Sandbox {
  const destroying: DestroyState = { done: null };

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

    // Calls at once share one removal, and one that succeeded stays done; a failed one is
    // forgotten, so the next call asks impd again.
    destroy: () => {
      destroying.done ??= removeOrForget(ctx, destroying);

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

  // impd can start an idle sleep between the route's open and the exec's arrival. The sleep holds
  // the exec until the imp wakes and ends the forward, so the route opens again once the exec starts.
  try {
    await exec.started;

    await ctx.routes.open(ctx.id, ctx.spec);
  } catch (error) {
    exec.close();
    throw error;
  }

  return toProcessIO(exec, ctx.killGraceMs);
}

async function removeOrForget(ctx: ImpSandboxContext, destroying: DestroyState): Promise<void> {
  try {
    await removeImpSandbox(ctx);
  } catch (error) {
    destroying.done = null;
    throw error;
  }
}

async function removeImpSandbox(ctx: ImpSandboxContext): Promise<void> {
  await ctx.routes.close(ctx.id);
  await ctx.port.removeImp(ctx.id);
}

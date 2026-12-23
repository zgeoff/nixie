import type { ExecSpec, Guest, ProcessIO } from '@heynixie/sandbox';
import { STOP_GRACE_MS, buildGuestFiles, runCommand, startExecStream } from '@heynixie/sandbox';
import type { ForwardRegistry } from '../runtime/build-forward-registry.ts';
import type { ImpPort } from '../types.ts';
import { toProcessIO } from './to-process-io.ts';

export interface ImpGuestContext {
  readonly port: ImpPort;
  readonly forwards: Pick<ForwardRegistry, 'reopen'>;

  // the imp's name
  readonly name: string;
}

export function buildImpGuest(ctx: ImpGuestContext): Guest {
  return {
    exec: async (command, signal) => {
      const io = await startImpProcess(ctx, command);

      return runCommand(io, command.stdin, signal);
    },
    spawn: async (command) => {
      const io = await startImpProcess(ctx, command);

      return startExecStream(io, command.maxMessageBytes);
    },
    ...buildGuestFiles({ startProcess: (command) => startImpProcess(ctx, command) }),
  };
}

// impd can end a forward, such as when it restarts, so each process opens it again first.
async function startImpProcess(ctx: ImpGuestContext, command: ExecSpec): Promise<ProcessIO> {
  await ctx.forwards.reopen(ctx.name);

  const exec = await ctx.port.openExec(ctx.name, command.argv, {
    env: command.env ?? {},
    ...(command.cwd === undefined ? {} : { cwd: command.cwd }),
    killGraceMs: STOP_GRACE_MS,
  });

  // impd can start an idle sleep between the forward's open and the exec's arrival. The sleep holds
  // the exec until the imp wakes and ends the forward, so it opens again once the exec starts.
  try {
    await exec.started;

    await ctx.forwards.reopen(ctx.name);
  } catch (error) {
    exec.close();
    throw error;
  }

  return toProcessIO(exec, STOP_GRACE_MS);
}

import type { ProcessIO } from '@heynixie/sandbox';
import { ignoreRejection } from '@zgeoff/std';
import type { ImpExec } from '../types';

export function toProcessIO(exec: ImpExec, killGraceMs: number): ProcessIO {
  const stopping = { isSent: false };

  return {
    stdout: exec.stdout,
    stderr: exec.stderr,
    write: exec.write,
    closeStdin: exec.closeStdin,
    exit: exec.exit,
    stop: () => {
      if (!stopping.isSent) {
        stopping.isSent = true;

        exec.sendSignal('SIGTERM');

        ignoreRejection(
          stopAfterGrace(exec, killGraceMs + 10_000),
          'a failed exit wait means that the process has ended',
        );
      }
    },
  };
}

async function stopAfterGrace(exec: ImpExec, delayMs: number): Promise<void> {
  const timer = Promise.withResolvers<'late'>();

  const timeout = setTimeout(() => {
    timer.resolve('late');
  }, delayMs);

  const outcome = await Promise.race([exec.exit, timer.promise]).catch(() => 'ended' as const);

  clearTimeout(timeout);

  if (outcome === 'late') {
    exec.close();
  }
}

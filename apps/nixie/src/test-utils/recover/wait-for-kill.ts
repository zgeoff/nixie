import { waitFor } from '@zgeoff/testing';
import type { ProcessHandle } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { formatKillLine } from './format-kill-line.ts';

// Short enough that the failure below, which names the point, comes before the lane's 15 s limit.
const KILL_WAIT_MS = 8000;
const SIGKILL_EXIT_CODE = 137;

// Waits for nixie to kill itself at the fault point it was started with. Throws, and names the
// point, when nixie still runs at the deadline or ended any other way.
export async function waitForKill(
  nixie: Pick<ProcessHandle, 'pid' | 'output' | 'stop'>,
  faultPoint: string,
  timeoutMs: number = KILL_WAIT_MS,
): Promise<void> {
  await waitFor(
    () => {
      invariant(!probeProcess(nixie.pid), `nixie still runs; its output:\n${nixie.output()}`);
    },
    { timeoutMs, label: `the kill at ${faultPoint}` },
  );

  // Nixie is gone, so this signal reaches only the model guests it left in its process group, and
  // the exit code is nixie's own.
  const exitCode = await nixie.stop('SIGKILL');

  const output = nixie.output();

  invariant(
    exitCode === SIGKILL_EXIT_CODE &&
      output.split('\n').includes(formatKillLine({ name: faultPoint })),
    `nixie exited with ${String(exitCode)}, and not by its kill at ${faultPoint}; its output:\n${output}`,
  );
}

function probeProcess(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}
